import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import os
import re
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from aws_ssm import validate_aws

BASE_URL = os.environ.get('TYPE3_PB_URL', '').rstrip('/')
EMAIL = os.environ.get('TYPE3_PB_ADMIN_EMAIL', '')
PASSWORD = os.environ.get('TYPE3_PB_ADMIN_PASSWORD', '')
WORKER_ID = f'ansible-{uuid.uuid4()}'
POLL_MS = int(os.environ.get('TYPE3_UPDATE_POLL_MS', '5000'))
PLAYBOOK = '/srv/ansible/update-type3-gcp.yml'
TOKEN = ''

if POLL_MS < 1000 or POLL_MS > 60000:
    raise RuntimeError('invalid_TYPE3_UPDATE_POLL_MS')


def authenticate():
    global TOKEN
    request = urllib.request.Request(
        BASE_URL + '/api/collections/_superusers/auth-with-password',
        data=json.dumps({'identity': EMAIL, 'password': PASSWORD}).encode(),
        headers={'Content-Type': 'application/json'}, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            TOKEN = json.loads(response.read()).get('token', '')
    except Exception as error:
        raise RuntimeError('pocketbase_auth_failed') from error
    if not TOKEN:
        raise RuntimeError('pocketbase_auth_failed')


def request(path, method='GET', body=None):
    global TOKEN
    payload = None if body is None else json.dumps(body).encode()
    headers = {'Authorization': TOKEN}
    if payload is not None:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE_URL + path, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as response:
            return None if response.status == 204 else json.loads(response.read())
    except urllib.error.HTTPError as error:
        if error.code == 401:
            authenticate()
            return request(path, method, body)
        raise RuntimeError(f'pocketbase_http_{error.code}') from None


def now_iso():
    return time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())


def expired(value):
    try:
        return datetime.fromisoformat(str(value).replace('Z', '+00:00')).astimezone(timezone.utc) <= datetime.now(timezone.utc)
    except (ValueError, TypeError):
        return True


def lease(target_id, action, owner, error=''):
    return request('/api/nyayasetu/update-lease', 'POST', {
        'id': target_id, 'action': action, 'owner': owner, 'error': error,
    })


def patch_target(target_id, fields):
    # The database clock decides expiry, even for a stale queue snapshot.
    return lease(target_id, 'reap', uuid.uuid4().hex)


def update_rollout(rollout_id):
    items = []
    page_number = 1
    while True:
        query = urllib.parse.urlencode({'perPage': '500', 'page': str(page_number), 'filter': f'rollout = "{rollout_id}"'})
        page = request('/api/collections/ns_update_targets/records?' + query)
        items.extend(page.get('items', []))
        if page_number * int(page.get('perPage', 500)) >= int(page.get('totalItems', len(items))):
            break
        page_number += 1
    terminal = {'declined', 'email_failed', 'succeeded', 'failed', 'expired', 'blocked'}
    if not items or any(item.get('status') not in terminal for item in items):
        return
    succeeded = sum(item.get('status') == 'succeeded' for item in items)
    failed = sum(item.get('status') in {'failed', 'blocked'} for item in items)
    status = 'succeeded' if succeeded == len(items) else 'partial' if succeeded else 'failed' if failed else 'cancelled'
    request('/api/collections/ns_update_rollouts/records/' + urllib.parse.quote(rollout_id), 'PATCH', {
        'status': status, 'finished_at': now_iso(),
        'detail': {'success_count': succeeded, 'failure_count': failed},
    })


def validate(target, firm):
    sub = str(target.get('firm_sub', ''))
    provider = firm.get('cloud_provider')
    firm_id = str(target.get('firm_id', ''))
    url = str(firm.get('firm_url', '')).rstrip('/')
    instance = str(firm.get('instance_name', ''))
    if (not re.fullmatch(r'[a-z0-9]{15}', firm_id) or
        not re.fullmatch(r'[a-z][a-z0-9-]{1,30}[a-z0-9]', sub) or '--' in sub or
        not re.fullmatch(r'[a-f0-9]{40}', str(target.get('release_sha', ''))) or
        target.get('firm') != firm.get('id') or firm_id != firm.get('id') or
        firm.get('sub') != sub or firm.get('deployment_type') != 'type3' or
        provider not in {'gcp', 'aws'} or firm.get('status') != 'active' or
        not re.fullmatch(r'https://[a-z0-9.-]+', url)):
        raise RuntimeError('invalid_update_target')
    # Old approval records were GCP-only. New approvals bind the target identity
    # to prevent an approved release from silently moving to a different VM.
    binding = (target.get('detail') or {}).get('target')
    if binding is None:
        if provider != 'gcp':
            raise RuntimeError('invalid_update_target')
    elif binding != {
        'provider': provider, 'instance': instance, 'url': url,
        'project': str(firm.get('gcp_project_id') or '') if provider == 'gcp' else str(firm.get('aws_account_id') or ''),
        'location': str(firm.get('gcp_zone') or '') if provider == 'gcp' else str(firm.get('aws_region') or ''),
    }:
        raise RuntimeError('invalid_update_target')
    info = {'sub': sub, 'firm_id': firm_id, 'provider': provider, 'instance_name': instance,
            'release_sha': target['release_sha'], 'firm_url': url, 'require_voice': True}
    if provider == 'gcp':
        project = str(firm.get('gcp_project_id', ''))
        zone = str(firm.get('gcp_zone', ''))
        if (instance != 'ns-' + sub or not re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]', project)
                or not re.fullmatch(r'[a-z]{2,}(?:-[a-z]+)+[0-9]-[a-z]', zone)):
            raise RuntimeError('invalid_update_target')
        deployer = str(firm.get('customer_service_account_email', '')) if firm.get('deployment_ownership') == 'customer' else ''
        if firm.get('deployment_ownership') == 'customer' and not re.fullmatch(
            rf'[a-z][a-z0-9-]*@{re.escape(project)}\.iam\.gserviceaccount\.com', deployer):
            raise RuntimeError('customer_update_access_not_configured')
        info.update(project_id=project, zone=zone, deployer=deployer)
    else:
        if firm.get('deployment_ownership') != 'customer':
            raise RuntimeError('invalid_update_target')
        info.update(account_id=str(firm.get('aws_account_id', '')), region=str(firm.get('aws_region', '')),
                    role_arn=str(firm.get('aws_role_arn', '')), external_id=str(firm.get('aws_external_id', '')))
        validate_aws(info)
        license_data = firm.get('license') or {}
        features = license_data.get('features') or {}
        if firm.get('aws_ai_mode') in {'customer', 'managed_google'} and features.get('voice') is False:
            info['require_voice'] = False
    return {'firm': info}


OUTCOMES = {'update_failed_rollback_incomplete', 'update_failed_rolled_back', 'update_version_changed'}


COMPONENTS = ('app', 'engine', 'voice', 'pocketbase', 'provisioner')


def release_images(sha):
    directory = os.getenv('TYPE3_IMAGE_MANIFEST_DIR')
    if not directory:
        return ''
    try:
        if not re.fullmatch('[a-f0-9]{40}', sha):
            raise ValueError()
        with open(os.path.join(directory, sha + '.json'), encoding='utf-8') as source:
            data = json.load(source)
        if data['release'] != sha or set(data['images']) != set(COMPONENTS):
            raise ValueError()
        refs = []
        for component in COMPONENTS:
            ref = data['images'][component]
            pattern = r'[a-z0-9][a-z0-9.-]+(?::[0-9]{1,5})?/(?:[a-z0-9][a-z0-9._-]*/)*nyayasetu-' + component + r'@sha256:[a-f0-9]{64}'
            if not re.fullmatch(pattern, ref):
                raise ValueError()
            refs.append(ref)
        return ' '.join(refs)
    except (KeyError, TypeError, ValueError, OSError):
        raise RuntimeError('invalid_release_manifest') from None


def run_ansible(target, firm):
    extra_vars = validate(target, firm)
    previous = str(target.get('previous_version') or '')
    if not re.fullmatch(r'[a-f0-9]{7,40}', previous) or firm.get('version') not in (previous, target['release_sha']):
        raise RuntimeError('update_version_changed')
    extra_vars['firm']['previous_version'] = previous
    extra_vars['firm']['images'] = release_images(target['release_sha'])
    with tempfile.NamedTemporaryFile('w', suffix='.json', prefix='ns-update-', delete=False) as file:
        os.chmod(file.name, 0o600)
        json.dump(extra_vars, file)
        vars_path = file.name
    try:
        subprocess.run(
            ['ansible-playbook', '-i', 'localhost,', PLAYBOOK, '--extra-vars', '@' + vars_path, '--timeout', '3600'],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, errors="replace", stderr=subprocess.DEVNULL,
            timeout=90 * 60, check=True,
            env={**os.environ, 'ANSIBLE_NOCOLOR': '1', 'ANSIBLE_HOST_KEY_CHECKING': 'False'})
    except subprocess.TimeoutExpired as error:
        raise RuntimeError('ansible_timeout') from error
    except FileNotFoundError as error:
        raise RuntimeError('ansible_runner_unavailable') from error
    except subprocess.CalledProcessError as error:
        for outcome in sorted(OUTCOMES):
            if 'NS_RESULT_' + outcome in (error.stdout or ''):
                raise RuntimeError(outcome) from None
        raise RuntimeError('ansible_update_failed') from None
    finally:
        try:
            os.unlink(vars_path)
        except FileNotFoundError:
            pass


def process(target):
    if target.get('status') in {'pending', 'approved'} and expired(target.get('expires')):
        patch_target(target['id'], {'status': 'expired'})
        update_rollout(target['rollout'])
        return
    if target.get('status') == 'running' and not expired(target.get('lease_expires')):
        return
    if target.get('status') == 'running':
        patch_target(target['id'], {'status': 'failed', 'last_error': 'update_lease_expired_review_vm',
                                    'finished_at': now_iso(), 'lease_owner': '', 'lease_expires': ''})
        update_rollout(target['rollout'])
        return
    if target.get('status') != 'approved':
        return
    owner = uuid.uuid4().hex
    claimed = lease(target['id'], 'claim', owner)
    if not claimed.get('changed'):
        return
    if claimed.get('status') != 'running':
        update_rollout(target['rollout'])
        return
    try:
        # Refresh after claiming. PocketBase can omit hidden firm_id in list responses.
        target = request('/api/collections/ns_update_targets/records/' + target['id'])
        target['firm_id'] = claimed['firm_id']
        firm = request('/api/collections/ns_firms/records/' + urllib.parse.quote(target['firm_id']))
        run_ansible(target, firm)
        try:
            lease(target['id'], 'complete', owner)
        except Exception:
            raise RuntimeError('update_version_sync_failed') from None
    except Exception as error:
        allowed = {'invalid_release_manifest', 'invalid_update_target', 'customer_update_access_not_configured', 'ansible_timeout', 'ansible_runner_unavailable', 'update_version_sync_failed'}
        code = str(error) if str(error) in allowed | OUTCOMES else 'ansible_update_failed'
        try:
            lease(target['id'], 'fail', owner, code)
        except Exception:
            pass
        print(json.dumps({'event': 'type3_update_failed', 'target_id': target.get('id'), 'error_code': code}), flush=True)
    try:
        update_rollout(target['rollout'])
    except Exception:
        pass


def poll():
    query = urllib.parse.urlencode({'perPage': '100', 'sort': 'created',
        'filter': 'status = "approved" || (status = "running" && lease_expires < @now) || (status = "pending" && expires < @now)'})
    items = request('/api/collections/ns_update_targets/records?' + query).get('items', [])
    # Reduce contention before the database checks exclusive ownership.
    # GCP shares SSH configuration. Only independent AWS jobs may overlap.
    setting = os.getenv('TYPE3_AWS_UPDATE_CONCURRENCY', '2')
    limit = int(setting) if setting in {'2', '3', '4'} else 1
    seen = set()
    jobs = []
    for target in items:
        if target.get('status') == 'pending' and not expired(target.get('expires')):
            continue
        key = target.get('firm_id') or target.get('firm')
        if key in seen:
            continue
        binding = (target.get('detail') or {}).get('target') or {}
        if jobs and binding.get('provider') != 'aws':
            break
        seen.add(key)
        jobs.append(target)
        if binding.get('provider') != 'aws' or len(jobs) >= limit:
            break
    if len(jobs) == 1:
        process(jobs[0])
    elif jobs:
        with ThreadPoolExecutor(max_workers=limit) as pool:
            list(pool.map(process, jobs))


def main():
    if not BASE_URL or not EMAIL or not PASSWORD:
        raise RuntimeError('pocketbase_configuration_missing')
    authenticate()
    print(json.dumps({'event': 'type3_ansible_runner_started', 'worker_id': WORKER_ID}), flush=True)
    while True:
        try:
            poll()
        except Exception:
            print(json.dumps({'event': 'type3_update_poll_failed', 'error_code': 'poll_failed'}), flush=True)
        time.sleep(POLL_MS / 1000)


if __name__ == '__main__':
    main()

import json
import os
import re
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE_URL = os.environ['TYPE3_PB_URL'].rstrip('/')
EMAIL = os.environ['TYPE3_PB_ADMIN_EMAIL']
PASSWORD = os.environ['TYPE3_PB_ADMIN_PASSWORD']
WORKER_ID = os.environ.get('TYPE3_UPDATE_WORKER_ID') or f'ansible-{uuid.uuid4()}'
POLL_MS = int(os.environ.get('TYPE3_UPDATE_POLL_MS', '5000'))
LEASE_MS = 2 * 60 * 60 * 1000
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


def patch_target(target_id, fields):
    return request('/api/collections/ns_update_targets/records/' + urllib.parse.quote(target_id), 'PATCH', fields)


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
    project = str(firm.get('gcp_project_id', ''))
    zone = str(firm.get('gcp_zone', ''))
    if (not re.fullmatch(r'[a-z0-9]{15}', str(target.get('firm_id', ''))) or
        not re.fullmatch(r'[a-z][a-z0-9-]{1,30}[a-z0-9]', sub) or
        not re.fullmatch(r'[a-f0-9]{40}', str(target.get('release_sha', ''))) or
        target.get('firm') != firm.get('id') or target.get('firm_id') != firm.get('id') or
        firm.get('sub') != sub or firm.get('deployment_type') != 'type3' or
        firm.get('cloud_provider') != 'gcp' or firm.get('status') != 'active' or
        firm.get('instance_name') != 'ns-' + sub or
        not re.fullmatch(r'[a-z][a-z0-9-]{4,28}[a-z0-9]', project) or
        not re.fullmatch(r'[a-z]{2,}(?:-[a-z]+)+[0-9]-[a-z]', zone) or
        not re.fullmatch(r'https://[a-z0-9.-]+', str(firm.get('firm_url', '')).rstrip('/'))):
        raise RuntimeError('invalid_update_target')
    deployer = str(firm.get('customer_service_account_email', '')) if firm.get('deployment_ownership') == 'customer' else ''
    if firm.get('deployment_ownership') == 'customer' and not re.fullmatch(
        rf'[a-z][a-z0-9-]*@{re.escape(project)}\.iam\.gserviceaccount\.com', deployer):
        raise RuntimeError('customer_update_access_not_configured')
    return {'firm': {
        'sub': sub, 'name': str(firm.get('name', '')),
        'instance_name': str(firm['instance_name']), 'project_id': project,
        'zone': zone, 'release_sha': target['release_sha'],
        'deployer': deployer, 'firm_url': str(firm['firm_url']).rstrip('/'),
    }}


def run_ansible(target, firm):
    extra_vars = validate(target, firm)
    with tempfile.NamedTemporaryFile('w', suffix='.json', prefix='ns-update-', delete=False) as file:
        os.chmod(file.name, 0o600)
        json.dump(extra_vars, file)
        vars_path = file.name
    try:
        subprocess.run(
            ['ansible-playbook', '-i', 'localhost,', PLAYBOOK, '--extra-vars', '@' + vars_path, '--timeout', '3600'],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=90 * 60, check=True,
            env={**os.environ, 'ANSIBLE_NOCOLOR': '1', 'ANSIBLE_HOST_KEY_CHECKING': 'False'})
    except subprocess.TimeoutExpired as error:
        raise RuntimeError('ansible_timeout') from error
    except FileNotFoundError as error:
        raise RuntimeError('ansible_runner_unavailable') from error
    except subprocess.CalledProcessError as error:
        raise RuntimeError('ansible_update_failed') from error
    finally:
        try:
            os.unlink(vars_path)
        except FileNotFoundError:
            pass


def process(target):
    if target.get('status') == 'pending' or (target.get('status') == 'approved' and target.get('expires', '') < now_iso()):
        patch_target(target['id'], {'status': 'expired'})
        update_rollout(target['rollout'])
        return
    if target.get('status') == 'running' and target.get('lease_expires') and target['lease_expires'] > now_iso():
        return
    started = target.get('started_at') or now_iso()
    patch_target(target['id'], {
        'status': 'running', 'lease_owner': WORKER_ID,
        'lease_expires': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() + LEASE_MS / 1000)),
        'started_at': started, 'attempt': int(target.get('attempt') or 0) + 1, 'last_error': '',
    })
    try:
        firm = request('/api/collections/ns_firms/records/' + urllib.parse.quote(str(target.get('firm_id', ''))))
        run_ansible(target, firm)
        patch_target(target['id'], {'status': 'succeeded', 'finished_at': now_iso(), 'lease_owner': '', 'lease_expires': '', 'last_error': ''})
        try:
            request('/api/collections/ns_firms/records/' + urllib.parse.quote(str(target.get('firm_id', ''))), 'PATCH', {
                'previous_version': str(target.get('previous_version') or firm.get('version') or ''),
                'version': str(target.get('release_sha', '')),
            })
        except Exception:
            print(json.dumps({'event': 'type3_update_version_sync_failed', 'target_id': target.get('id')}), flush=True)
    except Exception as error:
        allowed = {'invalid_update_target', 'customer_update_access_not_configured', 'ansible_timeout', 'ansible_runner_unavailable'}
        code = str(error) if str(error) in allowed else 'ansible_update_failed'
        try:
            patch_target(target['id'], {'status': 'failed', 'finished_at': now_iso(), 'lease_owner': '', 'lease_expires': '', 'last_error': code})
        except Exception:
            pass
        print(json.dumps({'event': 'type3_update_failed', 'target_id': target.get('id'), 'error_code': code}), flush=True)
    try:
        update_rollout(target['rollout'])
    except Exception:
        pass


def poll():
    query = urllib.parse.urlencode({'perPage': '100', 'sort': 'created',
        'filter': 'status = "approved" || (status = "approved" && expires < @now) || (status = "running" && lease_expires < @now) || (status = "pending" && expires < @now)'})
    items = request('/api/collections/ns_update_targets/records?' + query).get('items', [])
    for target in items:
        process(target)


authenticate()
print(json.dumps({'event': 'type3_ansible_runner_started', 'worker_id': WORKER_ID}), flush=True)
while True:
    try:
        poll()
    except Exception as error:
        print(json.dumps({'event': 'type3_update_poll_failed', 'error_code': str(error)}), flush=True)
    time.sleep(POLL_MS / 1000)

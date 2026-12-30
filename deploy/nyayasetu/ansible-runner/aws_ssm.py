"""Run one approved update via AWS SSM using ephemeral, customer-scoped STS credentials."""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request


class UpdateError(RuntimeError):
    pass


def aws(args, env):
    try:
        result = subprocess.run(
            ['aws', *args, '--output', 'json'], env=env, check=True,
            capture_output=True, text=True, timeout=45)
        return json.loads(result.stdout)
    except subprocess.CalledProcessError as error:
        # Fixed diagnostics only. Never emit raw API output (it may contain credentials).
        if 'InvocationDoesNotExist' in error.stderr:
            raise UpdateError('invocation_pending') from None
        raise UpdateError('aws_api_failed') from None
    except (ValueError, OSError, subprocess.TimeoutExpired):
        raise UpdateError('aws_api_failed') from None


def metadata_token(audience):
    url = ('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?'
           + urllib.parse.urlencode({'audience': audience, 'format': 'full'}))
    request = urllib.request.Request(url, headers={'Metadata-Flavor': 'Google'})
    with urllib.request.urlopen(request, timeout=5) as response:
        return response.read(32768).decode()


def validate_aws(firm):
    account = firm['account_id']
    region = firm['region']
    role = firm['role_arn']
    external = firm['external_id']
    firm_id = firm['firm_id']
    if not (re.fullmatch(r'[0-9]{12}', account)
            and re.fullmatch(r'[a-z]{2}-[a-z]+-[0-9]', region)
            and re.fullmatch(r'[a-z0-9]{15}', firm_id)
            and re.fullmatch(r'arn:aws:iam::' + account + r':role/[A-Za-z0-9+=,.@_/-]+', role)
            and re.fullmatch(r'[A-Za-z0-9+=,.@:/_-]{16,1224}', external)
            and re.fullmatch(r'i-(?:[0-9a-f]{8}|[0-9a-f]{17})', firm['instance_name'])):
        raise UpdateError('invalid_update_target')
    prefix = 'arn:aws:iam::' + account + ':role/NyayaSetuDirect-'
    if role.startswith(prefix):
        if not re.fullmatch(r'[a-f0-9]{24}', external) or external[:15] != firm_id or role != prefix + external:
            raise UpdateError('invalid_direct_approval')
        return 'https://sts.amazonaws.com/nyayasetu/' + account + '/' + region + '/' + external
    return None


def credentials(firm):
    audience = validate_aws(firm)
    broker = os.environ.get('TYPE3_AWS_BROKER_ROLE_ARN', '')
    if not audience and not re.fullmatch(r'arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_/-]+', broker):
        raise UpdateError('aws_broker_missing')
    # Remove inherited AWS settings, including profiles and endpoint overrides.
    env = {k: v for k, v in os.environ.items() if not k.startswith('AWS_')}
    env.update(AWS_REGION=firm['region'], AWS_DEFAULT_REGION=firm['region'], AWS_PAGER='',
               AWS_EC2_METADATA_DISABLED='true', AWS_CONFIG_FILE='/dev/null',
               AWS_SHARED_CREDENTIALS_FILE='/dev/null')
    with tempfile.NamedTemporaryFile(mode='w', prefix='ns-aws-token-') as token:
        token.write(metadata_token(audience or 'sts.amazonaws.com'))
        token.flush()
        if audience:
            args = ['sts', 'assume-role-with-web-identity', '--role-arn', firm['role_arn'],
                    '--role-session-name', 'nyayasetu-update', '--web-identity-token',
                    'file://' + token.name, '--duration-seconds', '3600']
        else:
            env.update(AWS_ROLE_ARN=broker, AWS_WEB_IDENTITY_TOKEN_FILE=token.name,
                       AWS_ROLE_SESSION_NAME='nyayasetu-broker')
            args = ['sts', 'assume-role', '--role-arn', firm['role_arn'], '--role-session-name',
                    'nyayasetu-update', '--external-id', firm['external_id'], '--duration-seconds', '3600']
        result = aws(args, env)['Credentials']
    for name in ('AWS_ROLE_ARN', 'AWS_WEB_IDENTITY_TOKEN_FILE', 'AWS_ROLE_SESSION_NAME'):
        env.pop(name, None)
    env.update(AWS_ACCESS_KEY_ID=result['AccessKeyId'], AWS_SECRET_ACCESS_KEY=result['SecretAccessKey'],
               AWS_SESSION_TOKEN=result['SessionToken'])
    identity = aws(['sts', 'get-caller-identity'], env)
    expected = ('arn:aws:sts::' + firm['account_id'] + ':assumed-role/'
                + firm['role_arn'].rsplit('/', 1)[-1] + '/nyayasetu-update')
    if identity.get('Account') != firm['account_id'] or identity.get('Arn') != expected:
        raise UpdateError('aws_account_mismatch')
    return env


def validate_instance(firm, env):
    response = aws(['ec2', 'describe-instances', '--instance-ids', firm['instance_name']], env)
    instances = [i for r in response.get('Reservations', []) for i in r.get('Instances', [])]
    if len(instances) != 1:
        raise UpdateError('aws_instance_mismatch')
    i = instances[0]
    tags = {t['Key']: t['Value'] for t in i.get('Tags', [])}
    ip = i.get('PublicIpAddress', '')
    expected = 'https://' + firm['sub'] + '.' + ip.replace('.', '-') + '.sslip.io'
    expected_profile = ('arn:aws:iam::' + firm['account_id'] + ':instance-profile/ns-'
                        + firm['firm_id'] + '-vm')
    if (i.get('InstanceId') != firm['instance_name'] or i.get('State', {}).get('Name') != 'running'
            or tags.get('FirmId') != firm['firm_id'] or tags.get('Application') != 'nyayasetu'
            or tags.get('Ownership') != 'customer' or tags.get('Name') != 'ns-' + firm['firm_id']
            or not re.fullmatch(r'[0-9]+(?:\.[0-9]+){3}', ip) or firm['firm_url'] != expected
            or i.get('IamInstanceProfile', {}).get('Arn') != expected_profile):
        raise UpdateError('aws_instance_mismatch')


def run(firm, script):
    env = credentials(firm)
    refreshed = time.monotonic()
    validate_instance(firm, env)
    # This is the prevalidated local Ansible template, not user-entered shell text.
    delimiter = 'NYAYASETU_APPROVED_UPDATE_EOF'
    if delimiter in script:
        raise UpdateError('invalid_update_script')
    command = 'bash -s <<\'' + delimiter + '\'\n' + script + '\n' + delimiter
    parameters = json.dumps({'commands': [command], 'executionTimeout': ['4500']})
    result = aws(['ssm', 'send-command', '--instance-ids', firm['instance_name'],
                  '--document-name', 'AWS-RunShellScript', '--parameters', parameters,
                  '--timeout-seconds', '120', '--comment', 'Nyaya Setu approved release update'], env)
    command_id = result['Command']['CommandId']
    if not re.fullmatch(r'[a-f0-9-]{36}', command_id):
        raise UpdateError('aws_command_identity_invalid')
    # Never resend after submission. A timed-out or interrupted worker must wait
    # for the VM lock/SSM execution to finish before a later approved retry.
    delay = 5
    deadline = time.monotonic() + 4800
    while time.monotonic() < deadline:
        if time.monotonic() - refreshed > 2400:
            env = credentials(firm)
            refreshed = time.monotonic()
        try:
            invocation = aws(['ssm', 'get-command-invocation', '--command-id', command_id,
                              '--instance-id', firm['instance_name']], env)
        except UpdateError as error:
            if str(error) != 'invocation_pending':
                raise
        else:
            status = invocation.get('Status')
            if status == 'Success':
                if invocation.get('ResponseCode') == 0 and 'update_healthy' in invocation.get('StandardOutputContent', '').splitlines():
                    return
                raise UpdateError('aws_update_health_unconfirmed')
            if status not in {'Pending', 'InProgress', 'Delayed', 'Cancelling'}:
                lines = (invocation.get('StandardOutputContent') or '').splitlines()
                for marker in ('update_failed_rollback_incomplete', 'update_failed_rolled_back', 'update_version_changed'):
                    if marker in lines:
                        raise UpdateError(marker)
                raise UpdateError('aws_update_failed')
        time.sleep(min(delay, max(0, deadline - time.monotonic())))
        delay = min(30, delay * 2)
    raise UpdateError('aws_update_timeout')


if __name__ == '__main__':
    try:
        payload = json.load(sys.stdin)
        run(payload['firm'], payload['script'])
    except UpdateError as error:
        if str(error) in {'update_failed_rollback_incomplete', 'update_failed_rolled_back', 'update_version_changed'}:
            print(str(error))
        sys.exit(1)
    except Exception:
        # Ansible uses no_log and the runner records a fixed error code.
        sys.exit(1)

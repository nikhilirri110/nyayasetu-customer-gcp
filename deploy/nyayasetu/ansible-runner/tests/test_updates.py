import copy
import pathlib
import os
import tempfile
import subprocess
import sys
import unittest
from unittest.mock import patch

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import aws_ssm
import server

FIRM_ID = 'abcd01234567890'
APPROVAL = FIRM_ID + '123456789'
SHA = 'a' * 40
INSTANCE = 'i-0123456789abcdef0'
ACCOUNT = '111122223333'


def aws_record():
    return dict(id=FIRM_ID, sub='sample-firm', deployment_type='type3',
                deployment_ownership='customer', status='active', cloud_provider='aws',
                instance_name=INSTANCE, firm_url='https://sample-firm.192-0-2-1.sslip.io',
                aws_account_id=ACCOUNT, aws_region='ap-south-1',
                aws_role_arn='arn:aws:iam::' + ACCOUNT + ':role/NyayaSetuDirect-' + APPROVAL,
                aws_external_id=APPROVAL, aws_ai_mode='customer', license={'features': {'voice': False}})


def target(firm):
    provider = firm['cloud_provider']
    return dict(firm_id=FIRM_ID, firm=FIRM_ID, firm_sub=firm['sub'], release_sha=SHA,
                detail={'target': dict(provider=provider, instance=firm['instance_name'], url=firm['firm_url'],
                                      project=firm.get('aws_account_id') if provider == 'aws' else firm['gcp_project_id'],
                                      location=firm.get('aws_region') if provider == 'aws' else firm['gcp_zone'])})


class TargetTests(unittest.TestCase):
    def test_aws_uses_approved_target_and_disabled_voice(self):
        firm = aws_record()
        obj = server.validate(target(firm), firm)['firm']
        self.assertEqual(obj['provider'], 'aws')
        self.assertFalse(obj['require_voice'])
        self.assertEqual(aws_ssm.validate_aws(obj), 'https://sts.amazonaws.com/nyayasetu/' + ACCOUNT + '/ap-south-1/' + APPROVAL)

    def test_gcp_still_uses_iap_impersonation(self):
        firm = dict(aws_record(), cloud_provider='gcp', instance_name='ns-sample-firm', gcp_project_id='customer-project',
                    gcp_zone='asia-south1-a', customer_service_account_email='ns-deployer@customer-project.iam.gserviceaccount.com')
        obj = server.validate(target(firm), firm)['firm']
        self.assertEqual(obj['provider'], 'gcp')
        self.assertEqual(obj['deployer'], firm['customer_service_account_email'])
        self.assertTrue(obj['require_voice'])
        old = target(firm)
        old['detail'] = {}
        self.assertEqual(server.validate(old, firm)['firm']['provider'], 'gcp')

    def test_aws_rejects_changed_target(self):
        firm = aws_record()
        approval = target(firm)
        firm['instance_name'] = 'i-aaaaaaaaaaaaaaaaa'
        with self.assertRaises(RuntimeError):
            server.validate(approval, firm)

    def test_aws_rejects_old_gcp_only_approval(self):
        firm = aws_record()
        approval = target(firm)
        approval['detail'] = {}
        with self.assertRaises(RuntimeError):
            server.validate(approval, firm)

    def test_direct_approval_rejects_foreign_firm(self):
        firm = aws_record()
        firm['aws_external_id'] = 'b' * 24
        firm['aws_role_arn'] = 'arn:aws:iam::' + ACCOUNT + ':role/NyayaSetuDirect-' + 'b' * 24
        with self.assertRaises(RuntimeError):
            server.validate(target(firm), firm)

    def test_expiry_accepts_pocketbase_time(self):
        self.assertTrue(server.expired('2000-01-01 00:00:00.000Z'))
        self.assertFalse(server.expired('2099-01-01 00:00:00.000Z'))

    def test_expired_lease_not_replayed(self):
        job = dict(id='target', rollout='rollout', status='running', lease_expires='2000-01-01T00:00:00Z')
        with patch.object(server, 'patch_target') as update, patch.object(server, 'update_rollout'), patch.object(server, 'run_ansible') as run:
            server.process(job)
            self.assertEqual(update.call_args.args[1]['last_error'], 'update_lease_expired_review_vm')
            run.assert_not_called()

    def test_expired_approval_does_not_run(self):
        job = dict(id='target', rollout='rollout', status='approved', expires='2000-01-01T00:00:00Z')
        with patch.object(server, 'patch_target') as update, patch.object(server, 'update_rollout'), patch.object(server, 'run_ansible') as run:
            server.process(job)
            self.assertEqual(update.call_args.args[1]['status'], 'expired')
            run.assert_not_called()


class SsmTests(unittest.TestCase):
    def setUp(self):
        firm = aws_record()
        self.firm = server.validate(target(firm), firm)['firm']
        self.instance = dict(InstanceId=INSTANCE, State={'Name': 'running'},
                             PublicIpAddress='192.0.2.1',
                             IamInstanceProfile={'Arn': 'arn:aws:iam::' + ACCOUNT + ':instance-profile/ns-' + FIRM_ID + '-vm'},
                             Tags=[{'Key': k, 'Value': v} for k, v in {'FirmId': FIRM_ID, 'Application': 'nyayasetu', 'Ownership': 'customer', 'Name': 'ns-' + FIRM_ID}.items()])
        self.command_id = '12345678-1234-1234-1234-123456789abc'

    def test_wrong_instance_tags_rejected(self):
        fixture = copy.deepcopy(self.instance)
        fixture['Tags'][0]['Value'] = 'foreign'
        with patch.object(aws_ssm, 'aws', return_value={'Reservations': [{'Instances': [fixture]}]}):
            with self.assertRaisesRegex(RuntimeError, 'aws_instance_mismatch'):
                aws_ssm.validate_instance(self.firm, {})

    def test_send_once_and_check_success(self):
        responses = [{'Reservations': [{'Instances': [self.instance]}]},
                     {'Command': {'CommandId': self.command_id}},
                     aws_ssm.UpdateError('invocation_pending'),
                     {'Status': 'InProgress'},
                     {'Status': 'Success', 'ResponseCode': 0, 'StandardOutputContent': 'update_healthy\n'}]
        with patch.object(aws_ssm, 'credentials', return_value={}), patch.object(aws_ssm, 'aws', side_effect=responses) as call, patch.object(aws_ssm.time, 'sleep'):
            aws_ssm.run(self.firm, 'echo update_healthy')
            sent = [c.args[0] for c in call.call_args_list if c.args[0][:2] == ['ssm', 'send-command']]
            self.assertEqual(len(sent), 1)
            self.assertIn(INSTANCE, sent[0])
            self.assertIn('AWS-RunShellScript', sent[0])

    def test_ssm_success_without_health_marker_fails(self):
        responses = [{'Reservations': [{'Instances': [self.instance]}]},
                     {'Command': {'CommandId': self.command_id}},
                     {'Status': 'Success', 'ResponseCode': 0, 'StandardOutputContent': ''}]
        with patch.object(aws_ssm, 'credentials', return_value={}), patch.object(aws_ssm, 'aws', side_effect=responses):
            with self.assertRaisesRegex(RuntimeError, 'health_unconfirmed'):
                aws_ssm.run(self.firm, 'echo update_healthy')

    def test_ssm_failure_is_not_reissued(self):
        responses = [{'Reservations': [{'Instances': [self.instance]}]},
                     {'Command': {'CommandId': self.command_id}},
                     {'Status': 'Failed', 'ResponseCode': 1}]
        with patch.object(aws_ssm, 'credentials', return_value={}), patch.object(aws_ssm, 'aws', side_effect=responses) as call:
            with self.assertRaisesRegex(RuntimeError, 'aws_update_failed'):
                aws_ssm.run(self.firm, 'exit 1')
            self.assertEqual(call.call_count, 3)

    def test_rendered_remote_script_bash_syntax(self):
        script = (ROOT / 'update-firm.sh.j2').read_text()
        for provider in ('gcp', 'aws'):
            rendered = script
            fields = {'firm.release_sha': SHA, 'firm.sub': 'sample-firm', 'firm.firm_url': self.firm['firm_url'],
                      'firm.provider': provider, 'firm.require_voice | ternary("true", "false")': 'true'}
            for key, value in fields.items():
                rendered = rendered.replace('{{ ' + key + ' }}', value)
            self.assertNotIn('{{', rendered)
            self.assertIn('.commit == $sha', rendered)
            self.assertIn('flock -n', rendered)
            subprocess.run(['bash', '-n'], input=rendered, text=True, check=True)

    def run_remote_fixture(self, version_response, recorded_voice='disabled', require_voice=False):
        # No cloud or real /opt writes: use a temporary stand-in VM and local mock commands.
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            home = root / 'vm'
            (home / 'src' / '.git').mkdir(parents=True)
            (home / 'firms' / 'sample-firm').mkdir(parents=True)
            (home / '.aws-customer').touch()
            (home / 'firms' / 'sample-firm' / '.env').write_text('NS_VERSION=' + SHA + '\n')
            (home / 'deployment-result.txt').write_text(
                'firm_slug=sample-firm\nurl=' + self.firm['firm_url'] + '\nvoice=' + recorded_voice + '\n')
            bin_dir = root / 'bin'
            bin_dir.mkdir()
            commands = {
                'git': '#!/bin/sh\ncase "$*" in *rev-parse*) echo ' + SHA + ';; esac\n',
                'curl': "#!/bin/sh\ncase \"$*\" in */api/version*) echo '" + '{"commit":"' + version_response + '"}' + "';; */voice/healthz*) exit 1;; esac\n",
                'sleep': '#!/bin/sh\nexit 0\n',
            }
            for name, script in commands.items():
                path = bin_dir / name
                path.write_text(script)
                path.chmod(0o755)
            script = (ROOT / 'update-firm.sh.j2').read_text().replace('NS_HOME=/opt/nyayasetu', 'NS_HOME=' + str(home))
            vals = {'firm.release_sha': SHA, 'firm.sub': 'sample-firm', 'firm.firm_url': self.firm['firm_url'],
                    'firm.provider': 'aws', 'firm.require_voice | ternary("true", "false")': str(require_voice).lower()}
            for key, value in vals.items():
                script = script.replace('{{ ' + key + ' }}', value)
            return subprocess.run(['bash'], input=script, text=True, capture_output=True,
                                  env={**os.environ, 'PATH': str(bin_dir) + ':' + os.environ['PATH']}, timeout=20)

    def test_exact_release_and_disabled_voice(self):
        result = self.run_remote_fixture(SHA)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('update_healthy', result.stdout)

    def test_http_200_with_wrong_commit_is_failure(self):
        result = self.run_remote_fixture('b' * 40)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('update_healthy', result.stdout)

    def test_enabled_voice_cannot_be_skipped(self):
        result = self.run_remote_fixture(SHA, recorded_voice='healthy', require_voice=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('update_healthy', result.stdout)


if __name__ == '__main__':
    unittest.main()

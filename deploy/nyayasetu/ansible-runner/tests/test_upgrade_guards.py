import os
import subprocess
import unittest
from unittest.mock import patch

from test_updates import aws_record, target, server, aws_ssm


class UpgradeGuardTests(unittest.TestCase):
    def setUp(self):
        self.firm = dict(aws_record(), version='b' * 40)
        self.job = dict(target(self.firm), previous_version=self.firm['version'])

    def test_stale_or_unknown_version_never_starts_ansible(self):
        with patch.object(server.subprocess, 'run') as run:
            for version in ('', 'c' * 40, None):
                with self.assertRaisesRegex(RuntimeError, 'update_version_changed'):
                    server.run_ansible(self.job, dict(self.firm, version=version))
            run.assert_not_called()

    def test_only_fixed_outcomes_reach_operator(self):
        for code in ('update_failed_rolled_back', 'update_failed_rollback_incomplete',
                     'update_version_changed', 'unexpected'):
            failure = subprocess.CalledProcessError(2, 'ansible', output='NS_RESULT_' + code)
            expected = 'ansible_update_failed' if code == 'unexpected' else code
            with patch.object(server.subprocess, 'run', side_effect=failure):
                with self.assertRaisesRegex(RuntimeError, '^' + expected + '$'):
                    server.run_ansible(self.job, self.firm)

    def test_concurrent_batch_deduplicates_firms_and_defers_gcp(self):
        items = [self.job, self.job, dict(self.job, firm_id='second'),
                 dict(self.job, firm_id='third', detail={})]
        with patch.dict(os.environ, TYPE3_AWS_UPDATE_CONCURRENCY='3'), \
                patch.object(server, 'request', return_value={'items': items}), \
                patch.object(server, 'process') as process:
            server.poll()
            self.assertCountEqual([c.args[0]['firm_id'] for c in process.call_args_list],
                                  [self.firm['id'], 'second'])

    def test_ssm_backoff_and_failed_rollback(self):
        responses = [{'Command': {'CommandId': 'a' * 36}}] + [
            {'Status': 'InProgress'} for _ in range(5)
        ] + [{'Status': 'Failed', 'StandardOutputContent': 'update_failed_rollback_incomplete\n'}]
        with patch.object(aws_ssm, 'credentials', return_value={}), \
                patch.object(aws_ssm, 'validate_instance'), \
                patch.object(aws_ssm, 'aws', side_effect=responses), \
                patch.object(aws_ssm.time, 'sleep') as sleep:
            with self.assertRaisesRegex(RuntimeError, 'update_failed_rollback_incomplete'):
                aws_ssm.run({'instance_name': 'i-0123456789abcdef0'}, 'exit 1')
            self.assertEqual([c.args[0] for c in sleep.call_args_list], [5, 10, 20, 30, 30])

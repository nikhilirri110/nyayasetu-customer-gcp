import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_updates import server, target, aws_record, SHA
import publish_images


class LeaseTests(unittest.TestCase):
    def test_contested_claim_does_not_launch(self):
        with patch.object(server, 'lease', return_value={'changed': False}), \
                patch.object(server, 'run_ansible') as run:
            server.process(dict(id='abc', status='approved', expires='2099-01-01T00:00:00Z'))
            run.assert_not_called()

    def test_completion_uses_unique_claim_token(self):
        job = dict(target(aws_record()), id='abc', status='approved', rollout='r', expires='2099-01-01T00:00:00Z')
        claimed = dict(changed=True, status='running', firm_id=job['firm_id'])
        with patch.object(server, 'lease', return_value=claimed) as lease, \
                patch.object(server, 'request', side_effect=[job, aws_record()]), \
                patch.object(server, 'run_ansible'), patch.object(server, 'update_rollout'):
            server.process(job)
            first, last = lease.call_args_list
            self.assertEqual(first.args[1], 'claim')
            self.assertEqual(last.args[1], 'complete')
            self.assertEqual(first.args[2], last.args[2])
            self.assertRegex(first.args[2], '^[a-f0-9]{32}$')

    def test_digest_roundtrip_and_no_fallback(self):
        def mock_build(args, check):
            if '--metadata-file' in args:
                Path(args[args.index('--metadata-file') + 1]).write_text(
                    json.dumps({'containerimage.digest': 'sha256:' + 'c' * 64}))
        with tempfile.TemporaryDirectory() as d, patch.dict(os.environ, TYPE3_IMAGE_MANIFEST_DIR=d), \
                patch.object(publish_images.subprocess, 'run', side_effect=mock_build):
            path = Path(d) / (SHA + '.json')
            publish_images.publish(SHA, 'registry.example.com/releases', path)
            self.assertEqual(len(server.release_images(SHA).split()), 5)
            data = json.loads(path.read_text())
            data['images']['app'] = 'registry.example.com/releases/nyayasetu-app:latest'
            path.write_text(json.dumps(data))
            with self.assertRaisesRegex(RuntimeError, 'invalid_release_manifest'):
                server.release_images(SHA)
            with self.assertRaisesRegex(RuntimeError, 'invalid_release_manifest'):
                server.release_images('b' * 40)

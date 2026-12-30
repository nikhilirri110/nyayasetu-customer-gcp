"""Build all five Type 3 images from one reviewed commit and emit pinned references."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile


def publish(sha, registry, output):
    if not re.fullmatch('[0-9a-f]{40}', sha) or not re.fullmatch(
            r'[a-z0-9][a-z0-9.-]+(?::[0-9]{1,5})?(?:/[a-z0-9][a-z0-9._-]*)*', registry):
        raise ValueError('Expected full commit SHA and registry/path without credentials')
    if output.exists():
        raise FileExistsError(output)
    images = {}
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        src = root / 'src'
        src.mkdir()
        archive = root / 'source.tar'
        subprocess.run(['git', 'archive', '--format=tar', '--output', str(archive), sha], check=True)
        subprocess.run(['tar', '-xf', str(archive), '-C', str(src)], check=True)
        (src / '.ns-version').write_text(sha + '\n')
        for name, context, dockerfile in [
            ('app', '.', 'Dockerfile.os'), ('engine', '.', 'engine/Dockerfile'),
            ('voice', '.', 'voice/Dockerfile'), ('pocketbase', 'infra/v5/pocketbase', 'Dockerfile'),
            ('provisioner', 'deploy/nyayasetu/provisioner', 'Dockerfile'),
        ]:
            repo = registry + '/nyayasetu-' + name
            meta = root / (name + '.json')
            args = ['docker', 'buildx', 'build', '--platform', 'linux/amd64', '--push',
                    '--label', 'org.opencontainers.image.revision=' + sha,
                    '--metadata-file', str(meta), '-f', str(src / context / dockerfile),
                    '-t', repo + ':' + sha]
            if name == 'app':
                for arg in ['COUNTRY_CODE=IN', 'NEXT_PUBLIC_OS_PB_URL=/pb', 'VOICE_UPSTREAM=http://voice:8790']:
                    args.extend(['--build-arg', arg])
            subprocess.run(args + [str(src / context)], check=True)
            digest = json.loads(meta.read_text())['containerimage.digest']
            if not re.fullmatch('sha256:[0-9a-f]{64}', digest):
                raise ValueError('Invalid registry digest')
            images[name] = repo + '@' + digest
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open('x', encoding='utf-8') as dest:
        json.dump({'release': sha, 'images': images}, dest, indent=2)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sha')
    parser.add_argument('registry')
    parser.add_argument('directory', type=Path)
    args = parser.parse_args()
    publish(args.sha, args.registry, args.directory / (args.sha + '.json'))

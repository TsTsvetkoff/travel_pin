"""Rebuild the public site after every save, and optionally push it to GitHub.

GitHub Pages serves docs/ from the main branch, so a new pin is online only when
docs/ changes there. The pins and docs/ are therefore committed and pushed together.
"""
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLISHED = ('locations.json', 'docs')


def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, check=True, capture_output=True, text=True, timeout=45,
                          env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'})


def refresh_and_publish(source):
    source = Path(source).resolve()
    if source != ROOT / 'locations.json':
        return f'Saved in {source.name}. The website was not rebuilt, because this is not the locations.json of this project.'

    push = os.environ.get('PAGES_AUTO_PUSH') == '1'
    remote, branch = os.environ.get('PAGES_REMOTE', 'origin'), os.environ.get('PAGES_BRANCH', 'main')
    if push:  # Check first, so a wrong setup does not leave half-published files behind.
        if remote.startswith('-') or branch.startswith('-'):
            raise ValueError('Invalid Git target')
        git('check-ref-format', '--branch', branch)
        if git('branch', '--show-current').stdout.strip() != branch:
            raise RuntimeError(f'Check out {branch} before auto-publishing')

    from build_static import build
    build(source=source, output=ROOT / 'docs')
    if not push:
        return 'Saved, and the website files in docs are rebuilt. Automatic publishing is off: commit and push locations.json and docs to put it online.'

    if git('status', '--porcelain', '--', *PUBLISHED).stdout:
        git('add', '--', *PUBLISHED)
        git('commit', '--only', '-m', 'Update travel pins', '--', *PUBLISHED)
    git('push', remote, f'HEAD:refs/heads/{branch}')
    return 'Saved and pushed to GitHub. The live website updates in a few minutes.'

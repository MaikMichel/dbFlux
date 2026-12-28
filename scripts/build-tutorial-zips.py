#!/usr/bin/env python3
"""Builds the ZIPs with the starting state of the tutorials (samples/todo) into docs/site/tutorials.

usage: python3 scripts/build-tutorial-zips.py   (before zensical build or serve)

A state holds the files of the states before it, plus its own; its own file wins. The scripts for the
database user and the workspace are rendered from the templates of dbFlux, so they are those the
configuration panel writes.
"""
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SAMPLE = ROOT / 'samples' / 'todo'
TARGET = ROOT / 'docs' / 'site' / 'tutorials'
TEMPLATES = ROOT / 'dist' / 'templates'

STATES = ['rest', 'apex', 'testing']
FOLDERS = ['apex', 'db/.hooks', 'reports', 'rest', 'static']    # empty at first, as the panel creates them

VALUES = {
    'data_schema': 'todo', 'app_schema': 'todo', 'db_app_pwd': 'todo_Pwd_26',
    'workspace': 'todo', 'user_name': 'wsadmin',
}
SETUP_SCRIPTS = {
    'db/_setup/users/01_create_todo.sql': 'user_single_app.tmpl.sql',
    'db/_setup/workspaces/todo/create_00_workspace.sql': 'create_workspace.tmpl.sql',
    'db/_setup/workspaces/todo/create_01_user_wsadmin.sql': 'create_workspace_user.tmpl.sql',
}


def render(template):
    text = (TEMPLATES / template).read_text(encoding='utf-8')
    # a missing value is a KeyError: the template got a new one
    return re.sub(r'\{\{\{?(\w+)\}?\}\}', lambda match: VALUES[match[1]], text).encode()


def main():
    files = {name: render(template) for name, template in SETUP_SCRIPTS.items()}
    folders = list(FOLDERS)
    for state in STATES:
        folder = SAMPLE / state
        if state == 'apex':
            folders.append('apex/f100')     # the target of Export APEX Application
        files.update({path.relative_to(folder).as_posix(): path.read_bytes()
                      for path in folder.rglob('*') if path.is_file() and path.name != '.DS_Store'})
        archive = TARGET / f'todo-{state}.zip'
        with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as out:
            for name in sorted([f'{name}/' for name in folders] + list(files)):
                # a fixed time, so the same sources give the same ZIP
                info = zipfile.ZipInfo(f'todo/{name}', (2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = (0o40755 << 16 | 0x10) if name.endswith('/') else 0o100644 << 16
                out.writestr(info, files.get(name, b''))
        print(f'{archive.relative_to(ROOT)}: {len(files)} files')


if __name__ == '__main__':
    main()

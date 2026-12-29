import { spawnSync } from 'node:child_process';

// the tutorial database: docs/site/tutorials/compose.yml
export const TNS = 'localhost:1521/FREEPDB1';
export const SYS_PASSWORD = 'dbFlow_Sys_23';
export const APP_PASSWORD = 'todo_Pwd_26';

function query(logon, sql) {
  const { stdout, error } = spawnSync('sqlplus', ['-s', '-l', logon],
    { input: `set heading off feedback off\n${sql}\n`, encoding: 'utf8', timeout: 10000 });
  if (error?.code === 'ENOENT') {
    throw new Error('sqlplus is not in the PATH');
  }
  return stdout ?? '';
}

const queryAsTodo = sql => query(`todo/"${APP_PASSWORD}"@${TNS}`, sql);

let checked = false;

/**
 * Every page starts with an install.sql that drops the user todo, so a run starts with a database that has none.
 * The script does not reset one itself. The user of an earlier page of the same run may go.
 */
export function requireNewDatabase() {
  if (checked) {
    return;
  }
  const answer = query(`sys/"${SYS_PASSWORD}"@${TNS} as sysdba`, "select 'USERS='||count(*) from all_users where username = 'TODO';");
  if (!answer.includes('USERS=')) {
    throw new Error(`The tutorial database does not answer at ${TNS}. Start it in docs/site/tutorials: docker compose up -d --wait`);
  }
  if (!answer.includes('USERS=0')) {
    throw new Error('The tutorial database already has the user todo. Start a new one in docs/site/tutorials (this deletes its data): docker compose down && docker compose up -d --wait');
  }
  checked = true;
}

/** Waits for the result in the database, not for a fixed time. */
async function until(what, reached, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (reached()) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`Timeout while waiting for ${what}`);
}

export const objectReady = (type, name, status = 'VALID') => until(`${type} ${name} (${status})`,
  () => queryAsTodo(`select 'STATUS='||status from user_objects where object_type = '${type}' and object_name = '${name}';`).includes(`STATUS=${status}`));

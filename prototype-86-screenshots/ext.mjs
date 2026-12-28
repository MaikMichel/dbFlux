import {cli,extDir} from './lib.mjs'; console.log(cli('--user-data-dir=/tmp/dfx-cli',`--extensions-dir=${extDir}`,'--install-extension','xyz.plsql-language'));

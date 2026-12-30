#!/usr/bin/env bash

# this is our source directory
SCRIPT_DIR="$( cd -- "$( dirname -- "${BASH_SOURCE[0]:-$0}"; )" &> /dev/null && pwd 2> /dev/null; )";

# let's include some global vars like color or some methods
source "${SCRIPT_DIR}/_lib.sh"

# initialze session vars like NLS or JAVA_TOOL_OPTIONS
initialize_session;

######################################################

# connections from args
CONN_ARRY=( "$@" )

# PWDs zu Array, separated by °: split by parameter expansion, because IFS='°' splits into
# its two bytes outside a UTF-8 locale (empty fields), and an unquoted expansion would glob.
# Same as test.sh; an empty last field is kept.
CONN_PASSES=()
pass_rest="${DBFLOW_DBPASSES}°"
while [[ -n "${pass_rest}" ]]; do
  CONN_PASSES+=( "${pass_rest%%°*}" )
  pass_rest="${pass_rest#*°}"
done
failed_connections=0

# the folder of a connection's schema (demo, or demo_app of proxy[demo_app]) below the db folder, which
# the problem lines name. A folder may be numbered (02_demo_app). With several, the first one that holds
# files counts (dbFlow's project generator adds an empty one); without any it is the schema
schema_folder() {
  local schema=$1 path name folder=""
  if [[ ${schema} == *"["* ]]; then
    schema="${schema#*[}"
    schema="${schema%]}"
  fi
  schema="$(printf '%s' "${schema}" | tr '[:upper:]' '[:lower:]')"
  for path in "${DBFLOW_DB_FOLDER}/${schema}" "${DBFLOW_DB_FOLDER}"/[0-9]*_*; do
    [[ -d "${path}" ]] || continue
    name="$(basename "${path}")"
    [[ "${name}" == "${schema}" || "$(strip_numeric_prefix "${name}" | tr '[:upper:]' '[:lower:]')" == "${schema}" ]] || continue
    folder="${folder:-${name}}"
    # a hidden file only keeps the folder (.gitkeep)
    if [[ -n "$(find "${path}" -type f ! -name '.*' | head -n 1)" ]]; then
      folder="${name}"
      break
    fi
  done
  printf '%s' "${folder:-${schema}}"
}

for index in "${!CONN_ARRY[@]}"; do
  l_conn=${CONN_ARRY[$index]}
  l_pass=${CONN_PASSES[$index]}
  l_folder="${DBFLOW_DB_FOLDER}/$(schema_folder "${l_conn}")"

  printf "${CLR_LBLUE}Compiling Connection ${l_conn}@${DBFLOW_DBTNS} ${NC}\n"
  ${DBFLOW_SQLCLI} -s -l ${l_conn}/"${l_pass}"@${DBFLOW_DBTNS} << EOF

set scan off
set define off
set heading off
set linesize 2500
set pagesize 9999
set sqlblanklines on

set feedback off
set serveroutput on

Declare
  l_color_on   constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_LVIOLETE}' end;
  l_color_off  constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_RESET}' end;
Begin
  dbms_output.put_line(l_color_on || rpad('DB-User:',     13, ' ') || l_color_off || USER);
  dbms_output.put_line(l_color_on || rpad('DB-Name:',     13, ' ') || l_color_off || ORA_DATABASE_NAME);
  dbms_output.put_line(l_color_on || rpad('DB-Time:',     13, ' ') || l_color_off || SYSTIMESTAMP);
  dbms_output.put_line(l_color_on || rpad('Compile All:', 13, ' ') || l_color_off || '${DBFLOW_SQL_COMPILE_OPTION}');
End;
/

Rem enable some PL/SQL Warnings
${DBFLOW_ENABLE_WARNINGS}

Rem an object that stays invalid is no error here, it is listed below. An error of compile_schema itself ends
Rem this connection without that list, which could show old errors
whenever sqlerror exit failure

Begin
  dbms_utility.compile_schema(schema => USER, compile_all => ${DBFLOW_SQL_COMPILE_OPTION});
  dbms_session.reset_package;
End;
/

set serveroutput on
Declare
  l_color_on   constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_LVIOLETE}' end;
  l_color_off  constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_RESET}' end;
Begin
  dbms_output.put_line(l_color_on || rpad('DB-Time:',     13, ' ') || l_color_off || SYSTIMESTAMP);
End;
/

prompt

Declare
  l_errors_exists   boolean := false;
  l_color_off       constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_RESET}' end;
  l_color_greenb    constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_GREENBGR}' end;
  l_color_green     constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_GREEN}' end;
  l_color_orangeb   constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_ORANGEBGR}' end;
  l_color_orange    constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_ORANGE}' end;
  l_color_redb      constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_REDBGR}' end;
  l_color_red       constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_RED}' end;

  l_color_blue      constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_LVIOLETE}' end;
  l_color_dgray     constant varchar2(200) := case when ${DBFLOW_COLOR_ON} then chr(27) || '${BSE_DGRAY}' end;
Begin
  for cur in (with errms as (select attribute, line||':'||position lpos, name, type,
                                    replace(substr(text, 1, instr(text, ':', 1, 1) -1), ' ') errtype,
                                    replace(substr(text, instr(text, ': ', 1, 1) + 2), chr(10), ' ') errtext,
                                    case
                                      when type = 'PACKAGE BODY' and exists(select 1 from user_source s where s.name = ue.name and s.type = 'PACKAGE' and instr(replace(lower(s.text), ' '), '--%suite') > 0) then '${l_folder}/tests/packages/'||lower(name)||'.pkb'
                                      when type = 'PACKAGE'      and exists(select 1 from user_source s where s.name = ue.name and s.type = 'PACKAGE' and instr(replace(lower(s.text), ' '), '--%suite') > 0) then '${l_folder}/tests/packages/'||lower(name)||'.pks'
                                      when type = 'PACKAGE BODY' then '${l_folder}/sources/packages/'||lower(name)||'.pkb'
                                      when type = 'PACKAGE'      then '${l_folder}/sources/packages/'||lower(name)||'.pks'
                                      when type = 'TYPE BODY'    then '${l_folder}/sources/types/'||lower(name)||'.tpb'
                                      when type = 'TYPE'         then '${l_folder}/sources/types/'||lower(name)||'.tps'
                                      when type = 'FUNCTION'     then '${l_folder}/sources/functions/'||lower(name)||'.sql'
                                      when type = 'PROCEDURE'    then '${l_folder}/sources/procedures/'||lower(name)||'.sql'
                                      when type = 'VIEW'         then '${l_folder}/views/'||lower(name)||'.sql'
                                      when type = 'TRIGGER'      then '${l_folder}/sources/triggers/'||lower(name)||'.sql'
                                    end wsfile
                               from user_errors ue
                              where attribute in ('ERROR', '${DBFLOW_SQL_WARNING_STRING}')
                                and message_number not in (${DBFLOW_SQL_WARNING_EXCLUDE})
                                and name not like 'BIN$%' -- exclude trash
                                )
                  select attribute, lpos, name, errtype, errtext, wsfile,
                         max(length(errtype)) over () mlen, max(length(lpos)) over () mlpos
                    from errms
               order by type, name, lpos)
  loop
    l_errors_exists := true;
    dbms_output.put_line(case when cur.attribute = 'WARNING' then l_color_orangeb else l_color_redb end || cur.attribute || l_color_off || ' ' ||
                         case when cur.attribute = 'WARNING' then l_color_orange else l_color_red end || rpad(cur.errtype, cur.mlen, ' ') || ' ' ||l_color_off ||
                         l_color_dgray || cur.wsfile || ':' || rpad(cur.lpos, cur.mlpos , ' ') || l_color_off ||' ' ||
                         case when cur.attribute = 'WARNING' then l_color_orange else l_color_red end || cur.errtext || l_color_off
                         );
  end loop;

  if not l_errors_exists then
    dbms_output.put_line(l_color_greenb || 'Successfully compiled' || l_color_off || '   ' || l_color_green || SYSTIMESTAMP || l_color_off);
  else
    dbms_output.put_line('------------------------------------------------------------------------------------');
    dbms_output.put_line(l_color_dgray||'due to a bug ('||l_color_off||'#170898'||l_color_dgray||') in VSCode there are no multiline error messages at the moment'||l_color_off);
  end if;
End;
/

EOF
  [[ $? -eq 0 ]] || failed_connections=$((failed_connections + 1))

  echo

done

if [[ ${failed_connections} -gt 0 ]]; then
  printf "${CLR_REDBGR}Error when compiling ${failed_connections} connection(s)${NC}\n"
  exit 1
fi

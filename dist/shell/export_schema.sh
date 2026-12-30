#!/usr/bin/env bash

# this is our source directory
SCRIPT_DIR="$( cd -- "$( dirname -- "${BASH_SOURCE[0]:-$0}"; )" &> /dev/null && pwd 2> /dev/null; )";

# let's include some global vars like color or some methods
source "${SCRIPT_DIR}/_lib.sh"

# initialze session vars like NLS or JAVA_TOOL_OPTIONS
initialize_session;

# setting dbFlux.mapping.dbFolder
DB_FOLDER="${DBFLOW_DB_FOLDER:-db}"

######################################################

printf "${CLR_LBLUE}Connection:${NC}      ${WHITE}${DBFLOW_DBUSER}/${DBFLOW_DBTNS}${NC}\n"
printf "${CLR_LBLUE}Schema:${NC}          ${WHITE}${DBFLOW_SCHEMA}${NC}\n"
printf "${CLR_LBLUE}Targetfolder:${NC}    ${WHITE}${DBFLOW_SCHEMA_NEW}${NC}\n"
printf "${CLR_LBLUE}Type:${NC}            ${WHITE}${DBFLOW_EXP_FOLDER}${NC}\n"
printf "${CLR_LBLUE}Object:${NC}          ${WHITE}${DBFLOW_EXP_FNAME}${NC}\n"
printf "${CLR_LBLUE}Grant w.Objects:${NC} ${WHITE}${DBFLOW_EXP_GRANTS_W_OBJ}${NC}\n"
echo
printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> exporting Schema ${DBFLOW_SCHEMA} to ${DB_FOLDER}/${DBFLOW_SCHEMA_NEW} ${NC}\n"
printf "${CLR_LBLUE}$(date '+%d.%m.%Y %H:%M:%S') >> ... this may take a while ${NC}\n"

ANOFUNCTIONS=$( cat "${SCRIPT_DIR}/../sql/export_anonymous_function.sql" )

# the export itself
if [[ ${DBFLOW_SQLCLI} == "sqlplus" ]]; then
  ## FullExport
  PREPSTMT=":contents := to_base64(get_zip(p_grant_with_object => ${DBFLOW_EXP_GRANTS_W_OBJ}));"

  ## Or just an object
  if [[ -n ${DBFLOW_EXP_FOLDER} ]]; then
    PREPSTMT=":contents :=  to_base64(get_zip(p_folder => '${DBFLOW_EXP_FOLDER}', p_file_name => '${DBFLOW_EXP_FNAME}', p_grant_with_object => ${DBFLOW_EXP_GRANTS_W_OBJ}));"
  fi

  sqlplus -s -l ${DBFLOW_DBUSER}/'"'"${DBFLOW_DBPASS}"'"'@${DBFLOW_DBTNS} << EOF > "${DB_FOLDER}/${DBFLOW_SCHEMA}".zip.base64
    set verify off
    set scan off
    set feedback off
    set heading off
    set trimout on
    set trimspool on
    set pagesize 0
    set linesize 5000
    set long 100000000
    set longchunksize 32767
    whenever sqlerror exit sql.sqlcode rollback
    variable contents clob
    DECLARE
      ${ANOFUNCTIONS}
    BEGIN
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SQLTERMINATOR',        true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'PRETTY',               true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'STORAGE',              false);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SEGMENT_ATTRIBUTES',   false);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'CONSTRAINTS',          true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'REF_CONSTRAINTS',      true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'CONSTRAINTS_AS_ALTER', true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'EMIT_SCHEMA',          false);
      ${PREPSTMT}
    END;
    /

    print contents

EOF

else
  ## FullExport
  PREPSTMT="v_content := to_base64(get_zip(p_grant_with_object => ${DBFLOW_EXP_GRANTS_W_OBJ}));"

  ## Or just an object
  if [[ -n ${DBFLOW_EXP_FNAME} ]]; then
    PREPSTMT="v_content := to_base64(get_zip(p_folder => '${DBFLOW_EXP_FOLDER}', p_file_name => '${DBFLOW_EXP_FNAME}', p_grant_with_object => ${DBFLOW_EXP_GRANTS_W_OBJ}));"
  fi

    sql -s -l ${DBFLOW_DBUSER}/'"'"${DBFLOW_DBPASS}"'"'@${DBFLOW_DBTNS} << EOF > "${DB_FOLDER}/${DBFLOW_SCHEMA}".zip.base64
    set verify off
    set scan off
    set feedback off
    set heading off
    set trimout on
    set trimspool on
    set pagesize 0
    set linesize 5000
    set longchunksize 32767
    set serveroutput on
    whenever sqlerror exit sql.sqlcode rollback
    DECLARE
      v_content clob;
      ${ANOFUNCTIONS}
    BEGIN
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SQLTERMINATOR',        true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'PRETTY',               true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'STORAGE',              false);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'SEGMENT_ATTRIBUTES',   false);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'CONSTRAINTS',          true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'REF_CONSTRAINTS',      true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'CONSTRAINTS_AS_ALTER', true);
      dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'EMIT_SCHEMA',          false);
      ${PREPSTMT}
      print_clob_to_output(v_content);
    END;
    /

EOF

fi

# unpack_export stops the script when the client printed no readable archive
unpack_export "${DB_FOLDER}/${DBFLOW_SCHEMA}" "${DB_FOLDER}/${DBFLOW_SCHEMA_NEW}" "schema file" || exit 1

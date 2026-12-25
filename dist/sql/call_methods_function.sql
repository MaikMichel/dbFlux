  --
  -- copyright by Tim Hall, see https://oracle-base.com/dba/script?category=miscellaneous&file=base64encode.sql
  function to_base64(p_blob in blob) return clob is
    l_bas64 CLOB;
    l_step PLS_INTEGER := 14400; -- make sure you set a multiple of 3 not higher than 24573
    -- size of a whole multiple of 48 is beneficial to get NEW_LINE after each 64 characters
  begin
    for i in 0 .. trunc((dbms_lob.getlength(p_blob) - 1 ) / l_step) loop
      l_bas64 := l_bas64 || utl_raw.cast_to_varchar2(utl_encode.base64_encode(dbms_lob.substr(p_blob, l_step, i * l_step + 1)));
    end loop;
    return l_bas64;
  end;

  -- prints the lines of the clob as they are; only a line longer than c_max_length is split
  procedure print_clob_to_output (p_clob IN clob) is
   c_max_length constant pls_integer := 8000;
   l_length     pls_integer := nvl(dbms_lob.getlength(p_clob), 0);
   l_offset     pls_integer := 1;
   l_line_end   pls_integer;
  begin
    while l_offset <= l_length loop
      l_line_end := dbms_lob.instr(p_clob, chr(10), l_offset);
      if l_line_end = 0 then
        l_line_end := l_length + 1;
      end if;
      if l_line_end - l_offset > c_max_length then
        dbms_output.put_line(dbms_lob.substr(p_clob, c_max_length, l_offset));
        l_offset := l_offset + c_max_length;
      else
        -- without a line, substr gets the length 0 and returns null: an empty line
        dbms_output.put_line(rtrim(dbms_lob.substr(p_clob, l_line_end - l_offset, l_offset), chr(13)));
        l_offset := l_line_end + 1;
      end if;
    end loop;
  end print_clob_to_output;

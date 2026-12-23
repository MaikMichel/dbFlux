-- level C fixture: REST module demo of the app schema, GET demo/ping
begin
  ords.define_module(
      p_module_name    => 'demo',
      p_base_path      => '/demo/',
      p_items_per_page => 25,
      p_status         => 'PUBLISHED',
      p_comments       => null);
  ords.define_template(
      p_module_name    => 'demo',
      p_pattern        => 'ping',
      p_priority       => 0,
      p_etag_type      => 'HASH',
      p_etag_query     => null,
      p_comments       => null);
  ords.define_handler(
      p_module_name    => 'demo',
      p_pattern        => 'ping',
      p_method         => 'GET',
      p_source_type    => 'json/item',
      p_items_per_page => 25,
      p_mimes_allowed  => null,
      p_comments       => null,
      p_source         => 'select ''pong'' as answer from dual');
  commit;
end;
/

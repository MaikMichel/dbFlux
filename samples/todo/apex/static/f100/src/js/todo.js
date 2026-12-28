// counts the open tasks above the list and marks the finished ones
apex.jQuery(function () {
  const rows = Array.from(document.querySelectorAll('#tasks [data-done]'));
  const open = rows.filter(function (row) { return row.dataset.done === 'N'; });

  rows.forEach(function (row) {
    row.classList.toggle('todo-done', row.dataset.done === 'Y');
  });
  document.querySelector('#tasks .todo-summary').textContent = open.length + ' of ' + rows.length + ' tasks open';
});

// Compares the reference lists with package.json:
//   - docs/site/reference/commands.md   id, title and key of every command
//   - README.md, "List of all commands" title and key of every command
//   - docs/site/reference/settings.md   every setting and its default
// usage: node scripts/check-docs-reference.js [root]
const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || '.');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const { commands, keybindings, configuration } = JSON.parse(read('package.json')).contributes;
const problems = [];

// Commands that belong to a view: its buttons, its context menu and the click on an item
const INTERNAL = [
  'dbflux.dblock.treeview.item_clicked',
  'dbflux.dblock.treeview.view_refresh',
  'dbflux.showTableDetails.treeview.copy_selection_with_comma',
  'dbflux.showTableDetails.treeview.copy_selection_with_semicomma',
  'dbflux.showTableDetails.treeview.copy_selection_with_colon',
  'dbflux.showTableDetails.treeview.copy_selection_with_colonequal',
  'dbflux.showTableDetails.treeview.clear_items',
  'dbflux.showTableDetails.treeview.clear_item',
  'dbflux.showTableDetails.treeview.refresh_items',
];

// the cells of all table rows, without the header and the line below it
function rows(markdown) {
  const lines = markdown.split(/\r?\n/);
  return lines.filter((line, i) => line.startsWith('|') && !/^\|[\s:|-]+\|$/.test(line) && !/^\|[\s:|-]+\|$/.test(lines[i + 1] || ''))
    .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
}

// reports what only one of the lists has; an entry that is there twice has to be twice in both
function compare(file, expected, found) {
  const rest = [...found];
  for (const entry of expected) {
    const index = rest.indexOf(entry);
    if (index < 0) {
      problems.push(`${file}: missing: ${entry}`);
    } else {
      rest.splice(index, 1);
    }
  }
  rest.forEach(entry => problems.push(`${file}: not in package.json: ${entry}`));
}

const withoutLink = cell => cell.replace(/^\[(.*)\]\(.*\)$/, '$1');
const entry = (...parts) => parts.filter(part => part !== '').join(' | ');

INTERNAL.filter(id => !commands.some(({ command }) => command === id))
  .forEach(id => problems.push(`scripts/check-docs-reference.js: not in package.json: ${id}`));
const listed = commands.filter(({ command }) => !INTERNAL.includes(command)).map(({ command, title }) => ({
  id: command, title, key: keybindings.filter(binding => binding.command === command).map(binding => binding.key).join(', '),
}));

compare('docs/site/reference/commands.md', listed.map(({ id, title, key }) => entry(id, title, key)),
  rows(read('docs/site/reference/commands.md')).map(([title, key, , id]) => entry(id.replace(/`/g, ''), withoutLink(title), key.replace(/\+\+/g, ''))));

const readmeList = read('README.md').split(/^## List of all commands.*$/m)[1];
if (readmeList === undefined) {
  problems.push('README.md: no heading "List of all commands"');
} else {
  compare('README.md', listed.map(({ title, key }) => entry(title, key)),
    rows(readmeList.split(/^#+ /m)[0]).map(([title, key]) => entry(withoutLink(title), key.replace(/`/g, ''))));
}

// an object has no default that fits into a cell: only the setting itself is compared
const settings = Object.assign({}, ...[configuration].flat().map(({ properties }) => properties));
const defaultOf = ({ type, default: value }) => type === 'object' ? '' : [value ?? ''].flat().join(', ').trim();
const isObject = name => settings[name] && settings[name].type === 'object';
compare('docs/site/reference/settings.md', Object.entries(settings).map(([name, setting]) => entry(name, defaultOf(setting))),
  rows(read('docs/site/reference/settings.md')).map(([name, value]) => [name.replace(/`/g, ''), value.replace(/`/g, '').trim()])
    .map(([name, value]) => entry(name, isObject(name) ? '' : value)));

if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${listed.length} commands and ${Object.keys(settings).length} settings compared with package.json, no problems.`);

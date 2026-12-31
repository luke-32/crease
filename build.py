#!/usr/bin/env python3
"""Packs src/ into one self-contained index.html, so it opens by double-click (browsers block separate module files on file://).
Run after every change in src/:  python3 build.py"""
import re
from pathlib import Path
root = Path(__file__).resolve().parent; src = root / 'src'; IMP = re.compile(r"^import \{([^}]*)\} from '\./(\w+)\.js';\n", re.M)
order, seen = [], set()
def visit(n):
    if n in seen: return
    seen.add(n); text = (src / f'{n}.js').read_text()
    for _, dep in IMP.findall(text): visit(dep)
    order.append((n, text))
visit('app')
out, done = ["'use strict';\nconst M = {" + ', '.join(f'{n}: {{}}' for n, _ in order) + '};'], set()
for n, text in order:
    def bring(m):
        names, dep = m[1].strip(), m[2]
        if dep in done: return f'const {{ {names} }} = M.{dep};\n'
        return ''.join(f'const {k} = (...a) => M.{dep}.{k}(...a);\n' for k in (x.strip() for x in names.split(',')))  # circular import: look it up when called
    text = IMP.sub(bring, text); names = re.findall(r'^export (?:async )?(?:function|const|class) (\w+)', text, re.M)
    assert all(re.search(r'^export (?:async )?(?:function|const|class) ' + x.strip() + r'\b', (src / f'{d}.js').read_text(), re.M) for ns, d in IMP.findall((src / f'{n}.js').read_text()) for x in ns.split(',')), f'{n}: imports a name that has no export line of its own'
    text = re.sub(r'^export ', '', text, flags=re.M); assert not re.search(r'^import ', text, re.M), n
    out.append(f"// {n}.js\n(() => {{\n{text}\nObject.assign(M.{n}, {{ {', '.join(names)} }});\n}})();"); done.add(n)
js = '\n'.join(out); assert '</script' not in js
page = (src / 'index.html').read_text(); tag = '<script type="module" src="app.js"></script>'; assert page.count(tag) == 1
(root / 'index.html').write_text(page.replace('<!doctype html>', '<!doctype html>\n<!-- Built from src/ by build.py. Edit src/, not this file. -->', 1).replace(tag, '<script>\n' + js + '\n</script>'))
print(f'index.html built, {len(order)} modules')

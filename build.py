"""يدمج كل الملفات في صفحة واحدة: python build.py  →  dist/GCSAR.html"""
import re, pathlib
root = pathlib.Path(__file__).parent
html = (root / 'index.html').read_text(encoding='utf-8')
read = lambda p: (root / p).read_text(encoding='utf-8-sig')
html = html.replace('<link rel="stylesheet" href="style.css">', '<style>\n' + read('style.css') + '</style>')
html = re.sub(r'<script src="(?!https)([^"]+)"></script>', lambda m: '<script>\n' + read(m[1]).replace('</script', '<\\/script') + '\n</script>', html)
(root / 'dist').mkdir(exist_ok=True)
(root / 'dist' / 'GCSAR.html').write_text(html, encoding='utf-8')
print('dist/GCSAR.html', len(html))

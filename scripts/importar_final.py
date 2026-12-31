"""Precios, talles y niveles desde la lista final de Axel (listapreciosfinaldiciembre31122026.xlsx).

La hoja trae una fila por prenda y talle: hasta tres colegios (A, B, C), niveles (D, E, F), prenda,
tipo, calidad, talle (letra, T normalizado, T original) y precio de lista. Este script:

1. Junta las filas seguidas de la misma prenda en un bloque y lo reparte entre los colegios marcados.
2. Reconoce a qué prenda de lista_web.csv corresponde cada bloque (mismo tipo y más precios iguales;
   NOMBRES resuelve las prendas nuevas o ambiguas). El nombre y el detalle quedan como en la web;
   el tipo y la calidad (Línea) salen del Excel.
3. Reemplaza talles, precios y niveles por los del Excel, una fila por nivel.

Una prenda de la web que no está en el Excel queda igual, salvo las de QUITAR. Todo se informa.

Uso:
    python scripts/importar_final.py EXCEL [--forzar]
Sin --forzar solo muestra los cambios. Después correr scripts/lista_web.py.
"""
import argparse
import csv
import re
import sys
from collections import Counter, OrderedDict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from lista_web import COLEGIOS, COLUMNAS, NIVELES, TALLES, norm, write_template  # noqa: E402
from xlsx_lite import load, rows  # noqa: E402

CSV = Path(__file__).parent.parent / 'lista_web.csv'
COLEGIO = {
    'colegio jose hernandez': 'cjh', 'instituto jose hernandez': 'ijh', 'emilio lamarca': 'el',
    'coelgio la merced': 'lm', 'colegio la merced': 'lm', 'instituto ballester': 'ib',
    'instituto santa ana': 'isa', 'alfonsina storini': 'as', 'colegio ruben dario': 'rd',
    'jardin belen': 'jb', 'san joaquin': 'sj', 'colegio fernando aguer': 'aguer',
    'profesorado ed fisica ijh': 'prof', 'jardin nenenlandya': 'jn',
}
PRENDA = {'porllera pantalon': 'pollera pantalon', 'buso': 'buzo'}
# Niveles que tiene cada colegio (el Excel mezcla los de los colegios que comparten fila).
SOLO = {'jn': {'Jardín'}, 'jb': {'Jardín'}, 'prof': {'Profesorado'}, 'rd': {'Primaria', 'Secundaria'},
        'ijh': {'Primaria', 'Secundaria'}, 'aguer': {'Primaria', 'Secundaria'}}
WEWENIL = 'wewenil con microfibra y lycra'
# (colegio, prenda, tipo) -> (Prenda, Modelo, Línea, Detalle) para lo nuevo o ambiguo.
NOMBRES = {}
for _c in ('ijh', 'aguer', 'prof'):
    NOMBRES[_c, 'short', 'nuevo'] = ('Short', '', 'Premium', WEWENIL)
    NOMBRES[_c, 'pollera pantalon', 'nueva'] = ('Pollera', 'pantalón algodón/lycra', 'Premium', '')
    NOMBRES[_c, 'pollera pantalon', 'microfibra'] = ('Pollera', 'pantalón', 'Premium', '')
    NOMBRES[_c, 'short', 'microfibra'] = ('Short', 'microfibra', 'Premium', '')
    NOMBRES[_c, 'remera', 'doble pique'] = ('Remera', 'algodón poliéster', 'Premium', '')
    NOMBRES[_c, 'remera', 'antitranspirante'] = ('Remera', 'poliéster', 'Premium', '')
NOMBRES['rd', 'short', 'rustico'] = NOMBRES['jn', 'short', 'rustico'] = ('Short', 'rústico', 'Premium', '')
NOMBRES['el', 'short', 'microfibra'] = ('Short', 'microfibra', 'Premium', '')
NOMBRES['ib', 'short', 'mujer'] = ('Short', 'mujer negro secundaria', 'Premium', '')
NOMBRES['ib', 'short', ''] = ('Short', 'hombre negro secundaria', 'Premium', '')
# Nombre viejo en la web -> nuevo: el Excel las marca también para secundaria.
RENOMBRAR = {('lm', 'pollera', 'primaria'): 'escocesa', ('el', 'short', 'primaria'): 'microfibra', ('aguer', 'short', 'primaria'): 'microfibra'}
# El Excel marca estas prendas para los colegios con los que comparte lista, pero no para este.
QUITAR = {('jn', 'chomba', ''), ('jn', 'chomba', 'algodon poliester'), ('prof', 'pollera', 'escocesa')}

CALIDAD = {'premium': 'Premium', 'clasico': 'Clásica', 'clasica': 'Clásica', 'calsica': 'Clásica'}
# Tipo del Excel, escrito para que lo lea el cliente.
TIPO = {
    'fino/grueso': 'Fino / grueso', 'super fino': 'Súper fino', 'termico/frisado': 'Térmico frisado',
    'doble pique': 'Doble piqué', 'pique': 'Piqué', 'pirque': 'Piqué', 'basquet': 'Básquet', 'rustico': 'Rústico',
    'algodon/lycra': 'Algodón y lycra', 'nueva': 'Algodón y lycra', 'nuevo': 'Gimnasia', 'doblre frisa capucha': 'Doble frisa con capucha',
    'polar antipilig': 'Polar', 'polar antipiling': 'Polar', 'jersey/bordada': 'Jersey bordada', 'pirque/estampada': 'Piqué estampada',
    'sarga inta': 'Gris sarga', 'vestir/gris': 'Gris de vestir', 'tablas/kilt': 'Kilt con tablas', 'cuadritos': 'A cuadritos',
}
# Donde el Excel repite el tipo o lo deja vacío: (colegio o '', prenda, modelo de la web) -> tipo.
TIPO_WEB = {
    ('', 'campera', 'de gimnasia (deportivo)'): 'Frisada deportiva',
    ('', 'campera', 'de gimnasia (wewenil con microfibra y lycra)'): 'Frisada wewenil',
    ('', 'campera', 'abrigo'): 'De abrigo',
    ('', 'pantalon', 'grueso achupinado'): 'Grueso',
    ('', 'pantalon', 'gris sarga de inta'): 'Gris sarga de inta',
    ('', 'remera', 'manga larga'): 'Manga larga',
    ('', 'short', 'hombre negro secundaria'): 'Negro de hombre',
    ('', 'short', 'mujer negro secundaria'): 'Negro de mujer',
    ('', 'short', 'rustico'): 'Rústico',
    ('isa', 'short', ''): 'Gimnasia',
}


def tipo_cliente(c, prenda, modelo, tipo):
    k = (norm(prenda), norm(modelo))
    t = TIPO_WEB.get((c, *k)) or TIPO_WEB.get(('', *k)) or TIPO.get(tipo, tipo)
    return t[:1].upper() + t[1:]


# Bloques que no se cargan (por su primera fila) y por qué.
SALTEAR = {
    794: 'mismos precios que el pantalón fino de la fila 757, que ya incluye Secundaria',
    875: 'la columna de precios está corrida y falta el último; quedan los precios de la web',
}


def num(v):
    m = re.fullmatch(r'T(\d+)', str(v or '').strip())
    return int(m.group(1)) if m else 0


def talle(prenda, c):
    """Talle como lo muestra la web: el número, o la letra del Excel (J) en los talles 1 a 4 de adulto."""
    k, orig = num(c.get(10)) or num(c.get(9)), num(c.get(11))
    if k <= 14:
        return str(k)
    if prenda == 'pantalon':
        return '44' if k == 16 else str(c[9]).strip().upper()
    if orig >= 36:
        return str(orig)
    if prenda == 'pollera':
        return str(k + 20)
    if prenda in ('short', 'pullover', 'pollera pantalon'):
        return str(k)
    return str(c[9]).strip().upper()


def bloques(path):
    z, shared, sheets = load(path)
    out, prev, avisos = [], -9, []
    for r, c in rows(z, shared, sheets[0][2]):
        prenda = norm(c.get(6, ''))
        if r < 4 or not prenda:
            prev = -9
            continue
        prenda = PRENDA.get(prenda, prenda)
        tipo, cal = norm(c.get(7, '')), norm(c.get(8, ''))
        clave = (prenda, tipo, cal)
        # Dos bloques cambian de palabra a mitad de camino: son la misma prenda.
        if r in (1202, 1739):
            out[-1]['ult'] = clave
        if r != prev + 1 or clave != out[-1]['ult']:
            out.append({'clave': clave, 'ult': clave, 'filas': []})
        prev = r
        cols = [COLEGIO[norm(c[k])] for k in (0, 1, 2) if norm(c.get(k, ''))]
        # En la sección compartida, "colegio" José Hernández es el Instituto (error de arrastre).
        if 198 <= r <= 436:
            cols = ['ijh' if x == 'cjh' else x for x in cols]
        niv = {NIVELES[norm(c[k])] for k in (3, 4, 5) if norm(c.get(k, '')) in NIVELES}
        # Fila sin nivel: vale el de la fila anterior de la misma prenda.
        if not niv and out[-1]['filas']:
            niv = out[-1]['filas'][-1]['niv']
        try:
            p = float(c.get(12, ''))
        except ValueError:
            p = None
        if not cols:
            avisos.append(f'fila {r}: {prenda} {tipo} {c.get(10, "")} sin colegio')
        out[-1]['filas'].append({'r': r, 'cols': cols, 'niv': niv, 't': talle(prenda, c), 'p': p})
    for b in out:
        # Arrastre de Excel: 39612, 39613, 39614 en talles seguidos es el mismo precio.
        base = None
        for f in b['filas']:
            if f['p'] is None:
                continue
            if base and abs(abs(f['p'] - base) - round(abs(f['p'] - base))) < 1e-6 and 0 < abs(f['p'] - base) <= 2:
                f['p'] = base
            base = f['p']
    return out, avisos


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('excel')
    ap.add_argument('--forzar', action='store_true', help='escribir lista_web.csv')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')

    col_id = {norm(v): k for k, v in COLEGIOS.items()}
    web = OrderedDict()  # (colegio, prenda, modelo, línea) -> datos de la prenda
    for f in csv.DictReader(CSV.read_text(encoding='utf-8-sig').splitlines(), delimiter=';'):
        c = col_id[norm(f['Colegio'])]
        mod = RENOMBRAR.get((c, norm(f['Prenda']), norm(f['Modelo'])), f['Modelo'])
        w = web.setdefault((c, norm(f['Prenda']), norm(mod), f['Línea']),
                           {'f': {**f, 'Modelo': mod}, 'filas': [], 'p': {}})
        w['filas'].append({**f, 'Modelo': mod})
        w['p'].update({t: round(float(f[t])) for t in TALLES if f.get(t)})

    bl, avisos = bloques(a.excel)
    nuevo, orden = {}, []
    for b in bl:
        prenda, tipo, cal = b['clave']
        if b['filas'][0]['r'] in SALTEAR:
            avisos.append(f'salteo fila {b["filas"][0]["r"]} {prenda} {tipo}: {SALTEAR[b["filas"][0]["r"]]}')
            continue
        por_col = OrderedDict()
        for f in b['filas']:
            for c in f['cols']:
                por_col.setdefault(c, []).append(f)
        for c, fs in por_col.items():
            donde = f'{c} fila {fs[0]["r"]} {prenda} {tipo} {cal}'
            if (c, prenda, tipo) in NOMBRES:
                p, m, li, det = NOMBRES[c, prenda, tipo]
                k = next((x for x in web if x[:3] == (c, norm(p), norm(m))), (c, norm(p), norm(m), li))
                if k not in web:
                    web[k] = {'f': {'Colegio': COLEGIOS[c], 'Prenda': p, 'Modelo': m, 'Línea': li, 'Detalle': det}, 'filas': [], 'p': {}}
                    orden.append(k)
            else:
                precios = Counter(round(f['p']) for f in fs if f['p'])
                tipo1 = prenda.split()[0]
                cands = []
                for k, w in web.items():
                    if k[0] != c or k in nuevo or not k[1].startswith(tipo1):
                        continue
                    n = sum((Counter(w['p'].values()) & precios).values())
                    niv_ok = ('secundaria' in k[2] or 'primaria' not in k[2]) if not any('Primaria' in f['niv'] for f in fs) else True
                    cands.append((n, niv_ok, 'primaria' in k[2] and not any('Secundaria' in f['niv'] for f in fs), -len(w['p']), k))
                cands.sort(key=lambda x: x[:4], reverse=True)
                if not cands or cands[0][0] < max(1, len(fs) // 2):
                    avisos.append(f'{donde}: no la reconozco en la web, queda afuera')
                    continue
                k = cands[0][4]
            tt = nuevo.setdefault(k, {'donde': donde, 't': OrderedDict()})['t']
            w = web[k]['f']
            w['Tipo'] = tipo_cliente(c, w['Prenda'], w['Modelo'], tipo)
            if cal in CALIDAD and w['Línea'] != CALIDAD[cal]:
                avisos.append(f'{donde}: calidad {w["Línea"] or "vacía"} -> {CALIDAD[cal]}')
                w['Línea'] = CALIDAD[cal]
            for f in fs:
                p = round(f['p']) if f['p'] else web[k]['p'].get(f['t'])
                if not f['p']:
                    avisos.append(f'{c} fila {f["r"]} {prenda} {tipo} talle {f["t"]}: sin precio en el Excel' + (f', queda {p} de la web' if p else ', no se carga'))
                if not p:
                    continue
                solo = SOLO.get(c, set(NIVELES.values()))
                niv = solo if len(solo) == 1 else f['niv'] & solo
                if not niv:
                    avisos.append(f'{c} fila {f["r"]} {prenda} talle {f["t"]}: sin nivel')
                if f['t'] in tt:
                    avisos.append(f'{c} fila {f["r"]} {prenda} talle {f["t"]} repetido')
                tt[f['t']] = (p, niv)

    salida = []
    for k, w in web.items():
        nom = f'{k[0]} {w["f"]["Prenda"]} {w["f"]["Modelo"]} {k[3]}'.replace('  ', ' ')
        if k[:3] in QUITAR:
            print(f'QUITO  {nom}')
            continue
        if k not in nuevo:
            salida.extend(w['filas'])
            if not k[1].startswith(('medias', 'numero', 'mochila', 'morral')):
                print(f'IGUAL  {nom} (no está en el Excel)')
            continue
        tt = nuevo[k]['t']
        viejo = w['p']
        cambios = [f'{t}: {viejo.get(t, "—")}→{tt[t][0] if t in tt else "—"}' for t in TALLES
                   if viejo.get(t) != (tt[t][0] if t in tt else None)]
        print(('NUEVA ' if not viejo else 'CAMBIA' if cambios else 'ok    '), nom, '<-', nuevo[k]['donde'], '|', ' '.join(cambios))
        for n in list(NIVELES.values()) + ['']:
            ts = {t: p for t, (p, niv) in tt.items() if (n in niv if n else not niv)}
            if ts:
                salida.append({**{c: w['f'].get(c, '') for c in COLUMNAS if c not in TALLES}, 'Nivel': n, **ts})
    print('--- avisos')
    for x in avisos:
        print(' ', x)
    # Las prendas nuevas van junto a las demás de su colegio.
    ids = {v: i for i, v in enumerate(COLEGIOS.values())}
    salida.sort(key=lambda f: ids[COLEGIOS[col_id[norm(f['Colegio'])]]])
    if a.forzar:
        write_template(salida, CSV)
        print(f'lista_web.csv actualizado ({len(salida)} filas). Ahora: python scripts/lista_web.py')
    else:
        print('(prueba: agregar --forzar para escribir lista_web.csv)')


if __name__ == '__main__':
    main()

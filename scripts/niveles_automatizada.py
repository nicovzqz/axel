"""Niveles por talle desde la tabla "automatizada" de Axel (hoja Hoja13 del Excel).

Esa tabla trae una fila por colegio, prenda, tipo, calidad y talle, con columnas que dicen en qué
niveles se usa ese talle (secundaria, primaria, jardín, profesorado). Este script:

1. Agrupa las filas seguidas de la misma prenda (un bloque = una prenda de un colegio).
2. Busca en lista_web.csv la fila de ese colegio con EXACTAMENTE los mismos precios en esos talles.
   Si algún precio no coincide, el bloque se saltea y se avisa (los precios no se tocan acá).
   Las copias repetidas más abajo en la hoja no coinciden con nada y también se saltean.
3. Reemplaza esa fila por una fila por nivel, cada una con sus talles. Los talles que la tabla no
   menciona quedan en una fila sin nivel (= todos los niveles).

Uso:
    python scripts/niveles_automatizada.py RUTA_AL_EXCEL [--hoja Hoja13] [--forzar]
Sin --forzar solo muestra lo que haría. Después correr scripts/lista_web.py.
"""
import argparse
import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from lista_web import COLUMNAS, NIVELES, TALLES, norm, talle_col, write_template  # noqa: E402
from xlsx_lite import load, rows  # noqa: E402

CSV = Path(__file__).parent.parent / 'lista_web.csv'
# Columnas de la tabla (0 = A): colegio, niveles, prenda, tipo, calidad, talle (etiqueta) y precio de lista.
C_COLEGIO, C_NIVELES, C_PRENDA, C_TIPO, C_CALIDAD, C_TALLE, C_LISTA = 2, (3, 4, 5), 6, 7, 8, 16, 12
ORDEN_NIV = list(NIVELES.values())
ALIAS_NIV = {**NIVELES, 'profesorado': 'Profesorado', 'prof': 'Profesorado'}


def bloques(path, hoja):
    z, shared, sheets = load(path)
    part = {n: p for n, _, p in sheets}[hoja]
    out, prev = [], None
    for r, c in rows(z, shared, part):
        if r <= 3 or not str(c.get(C_COLEGIO, '')).strip() or C_LISTA not in c:
            prev = None
            continue
        try:
            p = round(float(c[C_LISTA]))
        except ValueError:
            prev = None
            continue
        clave = tuple(norm(c.get(k, '')) for k in (C_PRENDA, C_TIPO, C_CALIDAD))
        if prev != clave or r != out[-1]['hasta'] + 1:
            out.append({'desde': r, 'hasta': r, 'colegio': norm(c[C_COLEGIO]), 'prenda': ' '.join(clave).strip(), 'talles': {}})
        b = out[-1]
        b['hasta'] = r
        niv = {ALIAS_NIV[norm(c[k])] for k in C_NIVELES if norm(c.get(k, '')) in ALIAS_NIV}
        b['talles'][talle_col(str(c.get(C_TALLE, '')))] = (p, niv)
        prev = clave
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('excel')
    ap.add_argument('--hoja', default='Hoja13')
    ap.add_argument('--forzar', action='store_true', help='escribir lista_web.csv')
    a = ap.parse_args()

    filas = list(csv.DictReader(CSV.read_text(encoding='utf-8-sig').splitlines(), delimiter=';'))
    asignado = {}  # fila del CSV -> {talle: niveles}
    for b in bloques(a.excel, a.hoja):
        donde = f'filas {b["desde"]}-{b["hasta"]} ({b["colegio"]}, {b["prenda"]})'
        tipo = b['prenda'].split()[0] if b['prenda'] else ''
        cands = [i for i, f in enumerate(filas) if norm(f['Colegio']) == b['colegio']
                 and norm(f['Prenda']).split()[0] == tipo
                 and all(f.get(t) and round(float(f[t])) == p for t, (p, _) in b['talles'].items())]
        if len(cands) > 1:
            # Mismos precios en dos prendas: decide la tela ("doble pique" -> la de piqué) o la que quedó libre.
            palabras = set(b['prenda'].split()[1:]) - {'premium', 'clasica', 'clasico', 'doble'}
            por_tela = [i for i in cands if palabras & set(norm(filas[i]['Modelo'] + ' ' + filas[i]['Detalle']).replace('/', ' ').split())]
            libres = [i for i in cands if i not in asignado]
            cands = por_tela if len(por_tela) == 1 else libres if len(libres) == 1 else cands
        if len(cands) != 1:
            print(f'  salteo {donde}: {"ninguna fila con esos precios" if not cands else "varias filas posibles"}')
            continue
        ts = asignado.setdefault(cands[0], {})
        for t, (_, niv) in b['talles'].items():
            ts.setdefault(t, niv)

    cambios = {}
    for i, ts in asignado.items():
        f = filas[i]
        por_nivel = {}
        for t in TALLES:
            if not f.get(t):
                continue
            niv = ts.get(t, set())
            for n in (sorted(niv, key=ORDEN_NIV.index) if niv else ['']):
                por_nivel.setdefault(n, {})[t] = f[t]
        cambios[i] = [{**{k: f[k] for k in COLUMNAS if k not in TALLES}, 'Nivel': n, **t} for n, t in por_nivel.items()]
        print(f'  {f["Colegio"]} · {f["Prenda"]} {f["Modelo"]} {f["Línea"]}: ' +
              ' | '.join(f'{n or "todos"}: {", ".join(t)}' for n, t in por_nivel.items()))

    salida = []
    for i, f in enumerate(filas):
        salida.extend(cambios.get(i, [f]))
    print(f'{len(cambios)} prendas con niveles por talle; {len(filas)} -> {len(salida)} filas')
    if a.forzar:
        write_template(salida, CSV)
        print('lista_web.csv actualizado. Ahora: python scripts/lista_web.py')
    else:
        print('(prueba: agregar --forzar para escribir lista_web.csv)')


if __name__ == '__main__':
    main()

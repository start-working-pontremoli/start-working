# /// script
# requires-python = ">=3.10"
# dependencies = ["gspread>=6"]
# ///
"""Census → map. Reads the answers to the two forms "Censimento Community 2026" (ITA and ENG) from Google Sheets, merges
them, keeps only first name, age, country and city of origin, writes them to census/census.csv, and from that CSV writes
src/data/people.json, the data of the map in "Da dove veniamo". Then run `npm run build`.

    uv run census/census_map.py                     # fetch the two sheets, write the CSV and the map
    uv run census/census_map.py --sheets ita.csv eng.csv   # the same from the two sheets downloaded as CSV
    uv run census/census_map.py --map-only          # only rebuild the map from census/census.csv (e.g. after fixing it by hand)

To fetch, Google needs to know it's you, once: in Google Cloud Console create an OAuth client ID of type "Desktop app"
(with the Google Sheets API enabled), download its JSON to .local/google-credentials.json (git-ignored). The first run
opens the browser to sign in; the token is kept in .local/google-token.json.

A full name keeps every word but the last (the surname): "Gian Marco Romeo" → "Gian Marco". Whoever left the name empty
gets it from census/names.csv (email,name; git-ignored, as it holds emails): each run adds there the emails still without a
name, to fill in; until then they stay off the map. A country the script doesn't know stops it with its name: add it to
COUNTRIES below.
"""
import argparse, csv, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHEETS = {'ita': '1nPbTxWo9zANMEpZMT6ugSAiTDpruZcnJPFaBCJC_Gcc', 'eng': '1qu4YhtUcVrMQpXvYch4uddIrMbhzJTiV2LeNhnEitmU'}
CSV = ROOT / 'census' / 'census.csv'
NAMES = ROOT / 'census' / 'names.csv'
PEOPLE = ROOT / 'src' / 'data' / 'people.json'
SVG = ROOT / 'src' / 'img' / 'world-map.svg'
# the columns, found by how their heading starts, in either language
COLUMNS = {'name': ('nome e cognome', 'full name'), 'age': ('età', 'age'), 'country': ('nazione di origine', 'country of origin'),
           'city': ('città di origine', 'city of origin')}
EMAILS = ('indirizzo email', 'email address', 'email')  # every such column; the first one filled in counts
# ISO code: (its name on the map, other ways people write it, lowercase)
PARTICLES = {'de', 'di', 'da', 'del', 'della', 'dei', 'degli', 'delle', 'dal', 'dalla', 'dello', 'la', 'lo', 'le', 'van', 'von', 'der', 'den', 'du', 'des', 'dos', 'das', 'mac', 'mc', "d'"}
COUNTRIES = {
    'IT': ('Italy', 'italia', 'italy', 'it'), 'DE': ('Germany', 'germania', 'germany', 'deutschland'),
    'FR': ('France', 'francia', 'france'), 'ES': ('Spain', 'spagna', 'spain', 'españa', 'espana'),
    'PT': ('Portugal', 'portogallo', 'portugal'), 'GB': ('United Kingdom', 'uk', 'regno unito', 'united kingdom', 'inghilterra', 'england', 'scotland', 'scozia', 'great britain', 'gran bretagna'),
    'IE': ('Ireland', 'irlanda', 'ireland'), 'NL': ('Netherlands', 'paesi bassi', 'olanda', 'netherlands', 'holland'),
    'BE': ('Belgium', 'belgio', 'belgium'), 'LU': ('Luxembourg', 'lussemburgo', 'luxembourg'),
    'CH': ('Switzerland', 'svizzera', 'switzerland', 'suisse', 'schweiz'), 'AT': ('Austria', 'austria', 'österreich'),
    'DK': ('Denmark', 'danimarca', 'denmark'), 'SE': ('Sweden', 'svezia', 'sweden'), 'NO': ('Norway', 'norvegia', 'norway'),
    'FI': ('Finland', 'finlandia', 'finland'), 'IS': ('Iceland', 'islanda', 'iceland'),
    'PL': ('Poland', 'polonia', 'poland'), 'CZ': ('Czechia', 'repubblica ceca', 'czechia', 'czech republic'),
    'SK': ('Slovakia', 'slovacchia', 'slovakia'), 'HU': ('Hungary', 'ungheria', 'hungary'), 'RO': ('Romania', 'romania'),
    'BG': ('Bulgaria', 'bulgaria'), 'GR': ('Greece', 'grecia', 'greece'), 'HR': ('Croatia', 'croazia', 'croatia'),
    'SI': ('Slovenia', 'slovenia'), 'RS': ('Serbia', 'serbia'), 'AL': ('Albania', 'albania'), 'UA': ('Ukraine', 'ucraina', 'ukraine'),
    'MD': ('Moldova', 'moldavia', 'moldova'), 'BY': ('Belarus', 'bielorussia', 'belarus'), 'RU': ('Russia', 'russia'),
    'LT': ('Lithuania', 'lituania', 'lithuania'), 'LV': ('Latvia', 'lettonia', 'latvia'), 'EE': ('Estonia', 'estonia'),
    'TR': ('Turkey', 'turchia', 'turkey', 'türkiye'), 'CY': ('Cyprus', 'cipro', 'cyprus'), 'IL': ('Israel', 'israele', 'israel'),
    'IR': ('Iran', 'iran'), 'IN': ('India', 'india'), 'CN': ('China', 'cina', 'china'), 'JP': ('Japan', 'giappone', 'japan'),
    'KR': ('South Korea', 'corea del sud', 'south korea', 'korea'), 'AU': ('Australia', 'australia'),
    'NZ': ('New Zealand', 'nuova zelanda', 'new zealand'), 'ZA': ('South Africa', 'sudafrica', 'south africa'),
    'MA': ('Morocco', 'marocco', 'morocco'), 'TN': ('Tunisia', 'tunisia'), 'EG': ('Egypt', 'egitto', 'egypt'),
    'US': ('United States of America', 'usa', 'us', 'stati uniti', "stati uniti d'america", 'united states', 'united states of america', 'america'),
    'CA': ('Canada', 'canada'), 'MX': ('Mexico', 'messico', 'mexico', 'méxico'), 'BR': ('Brazil', 'brasile', 'brazil', 'brasil'),
    'AR': ('Argentina', 'argentina'), 'CL': ('Chile', 'cile', 'chile'), 'UY': ('Uruguay', 'uruguay'), 'PE': ('Peru', 'perù', 'peru'),
    'BO': ('Bolivia', 'bolivia'), 'CO': ('Colombia', 'colombia'), 'VE': ('Venezuela', 'venezuela'), 'EC': ('Ecuador', 'ecuador'),
    'CU': ('Cuba', 'cuba'),
}
ALIAS = {a: code for code, (name, *names) in COUNTRIES.items() for a in (name.lower(), *names)}


def fetch():
    """the two sheets' rows, each a list of rows with the heading first"""
    import gspread
    creds = ROOT / '.local' / 'google-credentials.json'
    if not creds.exists():
        sys.exit(f'Missing {creds.relative_to(ROOT)}: see how to make it at the top of this script.')
    gc = gspread.oauth(scopes=['https://www.googleapis.com/auth/spreadsheets.readonly'],
                       credentials_filename=str(creds), authorized_user_filename=str(ROOT / '.local' / 'google-token.json'))
    return [gc.open_by_key(key).sheet1.get_all_values() for key in SHEETS.values()]


def read_csv(path):
    with open(path, newline='', encoding='utf-8-sig') as f:
        return list(csv.reader(f))


def first_name(full):
    words = full.replace('.', ' ').split()
    words = words[:-1] if len(words) > 1 else words  # all but the surname
    while len(words) > 1 and words[-1].lower() in PARTICLES:  # and the start of one: "Valentina De Vico" → "Valentina"
        words.pop()
    words = [w for w in words if len(w) > 1 or len(words) == 1]  # no lone initials
    return ' '.join(w if any(c.isupper() for c in w[1:]) and not w.isupper() else w.capitalize() for w in words)


def tidy_city(city):
    city = city.strip().rstrip('.').strip()
    return city[0].upper() + city[1:] if city.islower() else city.title() if city.isupper() else city


def people(sheet, names, missing):
    """name, age, country, city from one sheet's rows; a missing name from names (by email), else the email to missing"""
    head = [h.strip().lower() for h in sheet[0]]
    col = {k: next(i for i, h in enumerate(head) if h.startswith(starts)) for k, starts in COLUMNS.items()}
    mails = [i for i, h in enumerate(head) if h.startswith(EMAILS)]
    for row in sheet[1:]:
        cell = lambda i: row[i].strip() if i < len(row) else ''
        get = lambda k: cell(col[k])
        if not (get('country') or get('city')):
            continue
        name = first_name(get('name'))
        if not name:
            email = next((cell(i).lower() for i in mails if cell(i)), '')
            name = names.get(email, '')
            if not name:
                missing.append(email)
                continue
        code = ALIAS.get(get('country').lower())
        yield {'name': name, 'age': re.sub(r'\D', '', get('age')), 'country': COUNTRIES[code][0] if code else get('country'),
               'city': tidy_city(get('city'))}


def write_map():
    ids = dict(re.findall(r'data-id="(\d+)" data-name="([^"]+)"', SVG.read_text()))
    by_name = {name: i for i, name in ids.items()}
    out, unknown = [], set()
    for p in csv.DictReader(open(CSV, encoding='utf-8')):
        code = ALIAS.get(p['country'].strip().lower())
        if not code:
            unknown.add(p['country'])
            continue
        out.append({'n': p['name'], 'a': int(p['age']) if p['age'] else None, 'c': code, 'id': by_name[COUNTRIES[code][0]], 'city': p['city']})
    if unknown:
        sys.exit('Countries I do not know: ' + ', '.join(sorted(unknown)) + ' — add them to COUNTRIES (or fix them in the CSV and use --map-only).')
    PEOPLE.write_text('{"people": [\n' + ',\n'.join(json.dumps(p, ensure_ascii=False) for p in out) + '\n]}\n', encoding='utf-8')
    countries = sorted({p['c'] for p in out})
    print(f'{PEOPLE.relative_to(ROOT)}: {len(out)} people from {len(countries)} countries ({", ".join(countries)})')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--sheets', nargs=2, metavar=('ITA.csv', 'ENG.csv'), help='read the two sheets from CSV files instead of Google')
    ap.add_argument('--map-only', action='store_true', help='only rebuild the map from census/census.csv')
    args = ap.parse_args()
    if not args.map_only:
        sheets = [read_csv(f) for f in args.sheets] if args.sheets else fetch()
        names = {}
        if NAMES.exists():
            names = {r['email'].strip().lower(): r['name'].strip() for r in csv.DictReader(open(NAMES, encoding='utf-8'))}
        rows, seen, missing = [], set(), []
        for sheet in sheets:
            for p in people(sheet, names, missing):
                key = (p['name'].lower(), p['age'], p['city'].lower())
                if key not in seen:  # one answer each, should someone fill in both forms
                    seen.add(key)
                    rows.append(p)
        CSV.parent.mkdir(exist_ok=True)
        with open(CSV, 'w', newline='', encoding='utf-8') as f:
            w = csv.DictWriter(f, ['name', 'age', 'country', 'city'])
            w.writeheader()
            w.writerows(rows)
        print(f'{CSV.relative_to(ROOT)}: {len(rows)} answers')
        if missing:
            new = [m for m in dict.fromkeys(missing) if m and m not in names]
            with open(NAMES, 'a', newline='', encoding='utf-8') as f:
                w = csv.writer(f, lineterminator='\n')
                if not NAMES.stat().st_size:
                    w.writerow(['email', 'name'])
                w.writerows([m, ''] for m in new)
            print(f'{len(missing)} answers without a name left off the map: write their names in {NAMES.relative_to(ROOT)} and run again')
    write_map()


if __name__ == '__main__':
    main()

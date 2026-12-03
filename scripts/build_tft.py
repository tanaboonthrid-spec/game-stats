"""Build data/tft.json for the live TFT set from CommunityDragon.

Usage:  python scripts/build_tft.py [cache_dir]
"""
import json, os, re, sys, urllib.request

CD = 'https://raw.communitydragon.org/latest'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'tft.json')


def get(url, cache, name):
    path = os.path.join(cache, name) if cache else None
    if path and os.path.exists(path):
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    req = urllib.request.Request(url, headers={'User-Agent': 'game-stats-build'})
    with urllib.request.urlopen(req, timeout=120) as r:
        raw = r.read()
    if path:
        with open(path, 'wb') as f:
            f.write(raw)
    return json.loads(raw)


def asset(path):
    """CommunityDragon serves game textures as png at a lowercase path."""
    if not path:
        return ''
    p = path.lower().replace('.tex', '.png').replace('.dds', '.png')
    return f'{CD}/game/{p}'


def clean(text):
    text = re.sub(r'<br\s*/?>', '\n', text or '')
    text = re.sub(r'<[^>]+>', '', text)
    text = re.sub(r'%i:[a-zA-Z]+%', '', text)
    return text.replace('&nbsp;', ' ').strip()


def live_set(data):
    """Highest-numbered regular set: mutator exactly 'TFTSet<N>' (not PvE / Pairs / Turbo / events).
    The 'name' field is not reliable (Set 18 is labelled 'Set10' in the data), so it is not used."""
    regular = [s for s in data['setData'] if re.fullmatch(r'TFTSet\d+', s.get('mutator', ''))
               and sum(1 for c in s['champions'] if c.get('traits') and 1 <= (c.get('cost') or 0) <= 5) >= 40]
    return max(regular, key=lambda s: s['number'])


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    cache = sys.argv[1] if len(sys.argv) > 1 else None
    if cache:
        os.makedirs(cache, exist_ok=True)
    meta = get(f'{CD}/content-metadata.json', None, None)
    data = get(f'{CD}/cdragon/tft/en_us.json', cache, 'tft.json')
    s = live_set(data)

    champs = []
    for c in s['champions']:
        if not c.get('traits') or not 1 <= (c.get('cost') or 0) <= 5:
            continue  # summons, dummies, PvE units
        st = c['stats']
        champs.append({
            'id': c['apiName'], 'name': c['name'], 'cost': c['cost'], 'traits': c['traits'],
            'icon': asset(c.get('tileIcon') or c.get('squareIcon') or c.get('icon')),
            'stats': {k: st.get(k) or 0 for k in ('hp', 'damage', 'attackSpeed', 'armor', 'magicResist',
                                                 'mana', 'initialMana', 'range', 'critChance', 'critMultiplier')},
            'ability': {
                'name': c['ability'].get('name', ''),
                'desc': clean(c['ability'].get('desc')),
                # values index 1..3 = 1★..3★
                'vars': [{'name': v['name'], 'stars': [round(x, 3) for x in (v.get('value') or [0, 0, 0, 0])[1:4]]}
                         for v in c['ability'].get('variables', []) if v.get('value')],
            },
        })

    used = {t for c in champs for t in c['traits']}
    traits = [{'name': t['name'], 'desc': clean(t.get('desc')), 'icon': asset(t.get('icon')),
               'breakpoints': sorted({e['minUnits'] for e in t.get('effects', []) if e.get('minUnits')})}
              for t in s['traits'] if t['name'] in used]

    by_api = {i['apiName']: i for i in data['items']}
    items = []
    for api in s['items']:
        it = by_api.get(api)
        if not it or len(it.get('composition') or []) != 2 or not it.get('name'):
            continue
        items.append({'name': it['name'], 'icon': asset(it.get('icon')), 'desc': clean(it.get('desc')),
                      'from': [by_api[x]['name'] for x in it['composition'] if x in by_api],
                      'effects': {k: v for k, v in (it.get('effects') or {}).items() if isinstance(v, (int, float)) and not k.startswith('{')}})

    out = {'version': meta['version'].split('+')[0], 'set': s['number'], 'champions': champs, 'traits': traits, 'items': items}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f"TFT set {s['number']}: {len(champs)} champions, {len(traits)} traits, {len(items)} items -> {os.path.normpath(OUT)}")


if __name__ == '__main__':
    main()

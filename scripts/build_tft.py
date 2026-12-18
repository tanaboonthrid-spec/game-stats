"""Build data/tft.json for the live TFT set from CommunityDragon.

Usage:  python scripts/build_tft.py [cache_dir]
"""
import json, os, re, sys, urllib.request

CD = 'https://raw.communitydragon.org/latest'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'tft.json')
SIM_OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'tft-sim.json')
BASE = ['BFSword', 'RecurveBow', 'NeedlesslyLargeRod', 'TearOfTheGoddess', 'ChainVest', 'NegatronCloak', 'GiantsBelt', 'SparringGloves']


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


DD = 'https://ddragon.leagueoflegends.com'


def ddragon_roster():
    """Data Dragon often gets a new set's roster (names, costs, icons, trait names) before
    CommunityDragon publishes full stats. Returns (set_number, champions, traits, version)."""
    v = get(f'{DD}/api/versions.json', None, None)[0]
    champs = get(f'{DD}/cdn/{v}/data/en_US/tft-champion.json', None, None)['data']
    traits = get(f'{DD}/cdn/{v}/data/en_US/tft-trait.json', None, None)['data']
    nums = [int(m.group(1)) for k in champs for m in [re.search(r'(\d{2})(?!.*\d)', k)] if m]
    set_no = max(set(nums), key=nums.count) if nums else 0
    out_c = [{'id': c['id'], 'name': c['name'], 'cost': c.get('cost') or c.get('tier') or 0, 'traits': [],
              'icon': f"{DD}/cdn/{v}/img/tft-champion/{c['image'].get('icon') or c['image']['full']}",
              'stats': None, 'ability': None}
             for c in champs.values() if 1 <= (c.get('cost') or 0) <= 5]
    out_t = [{'name': t['name'], 'desc': '', 'icon': f"{DD}/cdn/{v}/img/tft-trait/{t['image']['full']}", 'breakpoints': []}
             for t in traits.values()]
    return set_no, out_c, out_t, v


def sim_items(data, set_item_names):
    """Craftable items of the set with their numeric effects, for the battle simulator.
    Set-specific copies (DA_*) carry no effects, so the matching TFT_Item_* entry is used."""
    by_api = {i['apiName']: i for i in data['items']}
    base = {f'TFT_Item_{b}' for b in BASE}

    def eff(it):
        out = {}
        for k, v in (it.get('effects') or {}).items():
            if isinstance(v, (int, float)) and not k.startswith('{'):
                out[k.replace('_NotStatBar', '')] = round(v, 4)
        return out

    comps = [{'id': a, 'name': by_api[a]['name'], 'icon': asset(by_api[a].get('icon')), 'effects': eff(by_api[a]), 'component': True}
             for a in sorted(base) if a in by_api]
    items = []
    for it in data['items']:
        c = it.get('composition') or []
        if (it['apiName'].startswith('TFT_Item_') and len(c) == 2 and all(x in base for x in c)
                and it.get('name') in set_item_names and 'Tactician' not in it['name'] and 'Thief' not in it['name']):
            items.append({'id': it['apiName'], 'name': it['name'], 'icon': asset(it.get('icon')), 'desc': clean(it.get('desc')),
                          'from': [by_api[x]['name'] for x in c], 'effects': eff(it)})
    seen, uniq = set(), []
    for it in sorted(items, key=lambda x: x['name']):
        if it['name'] not in seen:
            seen.add(it['name']); uniq.append(it)
    return comps, uniq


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

    # Battle simulator: always the newest set that has full stats on CommunityDragon.
    comps, sim_it = sim_items(data, {by_api[a]['name'] for a in s['items'] if a in by_api and by_api[a].get('name')})
    sim = {'version': out['version'], 'set': s['number'], 'champions': champs, 'traits': traits, 'components': comps, 'items': sim_it}
    os.makedirs(os.path.dirname(SIM_OUT), exist_ok=True)
    with open(SIM_OUT, 'w', encoding='utf-8') as f:
        json.dump(sim, f, ensure_ascii=False, separators=(',', ':'))
    print(f"TFT simulator data: set {s['number']}, {len(champs)} champions, {len(sim_it)} items -> {os.path.normpath(SIM_OUT)}")

    # A newer set on Data Dragon than on CommunityDragon = the set just launched: publish its roster now,
    # full stats arrive automatically on a later daily run once CommunityDragon updates.
    try:
        dd_set, dd_champs, dd_traits, dd_v = ddragon_roster()
    except Exception as e:  # noqa: BLE001
        dd_set = 0
        print('Data Dragon roster check failed:', e)
    if dd_set > s['number'] and dd_champs:
        out = {'version': dd_v, 'set': dd_set, 'partial': True, 'champions': dd_champs, 'traits': dd_traits, 'items': [],
               'note': f'CommunityDragon has not published set {dd_set} stats yet (it has set {s["number"]})'}
        champs, traits, items = dd_champs, dd_traits, []
        s = {'number': dd_set}
        print(f'Using Data Dragon roster for set {dd_set} (stats pending)')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print(f"TFT set {s['number']}: {len(champs)} champions, {len(traits)} traits, {len(items)} items -> {os.path.normpath(OUT)}")


if __name__ == '__main__':
    main()

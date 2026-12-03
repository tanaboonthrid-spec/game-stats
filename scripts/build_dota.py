"""Build data/dota.json: Dota 2 hero stats + win/pick rate per rank bracket (OpenDota).

Usage:  python scripts/build_dota.py
"""
import json, os, sys, time, urllib.request

API = 'https://api.opendota.com/api'
CDN = 'https://cdn.cloudflare.steamstatic.com'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'dota.json')
# OpenDota groups Immortal together with Divine (bracket 7)
BRACKETS = ['Herald', 'Guardian', 'Crusader', 'Archon', 'Legend', 'Ancient', 'Divine+']
KEEP = ['base_health', 'base_health_regen', 'base_mana', 'base_armor', 'base_mr', 'base_attack_min', 'base_attack_max',
        'base_str', 'base_agi', 'base_int', 'str_gain', 'agi_gain', 'int_gain', 'attack_range', 'attack_rate',
        'move_speed', 'base_attack_time', 'attack_point']


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'game-stats-build'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    heroes = get(f'{API}/heroStats')
    patches = get('https://raw.githubusercontent.com/odota/dotaconstants/master/build/patch.json')
    out = []
    for h in heroes:
        ranks = []
        for i, name in enumerate(BRACKETS, start=1):
            pick, win = h.get(f'{i}_pick') or 0, h.get(f'{i}_win') or 0
            ranks.append({'bracket': name, 'pick': pick, 'win': win})
        out.append({
            'id': h['id'], 'name': h['localized_name'], 'attr': h.get('primary_attr'), 'attack': h.get('attack_type'),
            'roles': h.get('roles', []), 'img': CDN + h['img'].split('?')[0], 'icon': CDN + h['icon'].split('?')[0],
            'stats': {k: h.get(k) for k in KEEP},
            'ranks': ranks,
            'pro': {'pick': h.get('pro_pick') or 0, 'win': h.get('pro_win') or 0, 'ban': h.get('pro_ban') or 0},
        })
    data = {'patch': patches[-1]['name'], 'updated': time.strftime('%Y-%m-%d'), 'brackets': BRACKETS, 'heroes': out}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print(f"Dota 2 patch {data['patch']}: {len(out)} heroes -> {os.path.normpath(OUT)}")


if __name__ == '__main__':
    main()

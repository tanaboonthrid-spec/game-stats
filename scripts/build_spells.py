"""Build data/spells.json: skill damage formulas for every champion, current patch.

Source: CommunityDragon (raw game files, updated every patch).
  - characters/<id>/<id>.bin.json -> spell DataValues + mSpellCalculations
  - lol.stringtable.json          -> tooltips: which calculation is shown as
                                     <physicalDamage>/<magicDamage>/<trueDamage>
Each damage calculation is reduced to a linear formula per champion level (1-18):
    damage = c + ad*AD + bonusAd*bonusAD + ap*AP + hp*HP + bonusHp*bonusHP + ...
so the website can evaluate it for any item build.

Usage:  python scripts/build_spells.py [cache_dir]
"""
import json, os, re, sys, urllib.request

CD = 'https://raw.communitydragon.org/latest'
DD = 'https://ddragon.leagueoflegends.com'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'spells.json')

# Skill ranks per champion level, standard order: 1Q 2W 3E, then max Q > W > E,
# R at 6/11/16, a basic skill can't exceed ceil(level/2).
def ranks_at(level):
    r = {'Q': 0, 'W': 0, 'E': 0, 'R': 0}
    for lvl in range(1, level + 1):
        if lvl in (6, 11, 16):
            r['R'] += 1
        elif lvl <= 3:
            r['QWE'[lvl - 1]] += 1
        else:
            for s in 'QWE':
                if r[s] < 5 and r[s] < (lvl + 1) // 2:
                    r[s] += 1
                    break
    return r


LEVELS = range(1, 19)

# mStat enum -> our stat key; mStatFormula: 0 total, 1 base, 2 bonus
STATS = {0: 'ap', 1: 'armor', 2: 'ad', 3: 'as', 5: 'mr', 11: 'hp'}
STAT_FORMULA = {0: '', 1: 'base', 2: 'bonus'}

unsupported = {}


def fetch(url, cache, name):
    path = os.path.join(cache, name)
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'lol-dps-ranking-build'})
        with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
            f.write(r.read())
    with open(path, encoding='utf-8') as f:
        return json.load(f)


class Lin(dict):
    """Linear form {'c': const, 'ad': coef, ...}"""
    def __add__(self, o):
        r = Lin(self)
        for k, v in o.items():
            r[k] = r.get(k, 0) + v
        return r

    def scale(self, s):
        return Lin({k: v * s for k, v in self.items()})

    def const_only(self):
        return all(k == 'c' or abs(v) < 1e-9 for k, v in self.items())


def C(x):
    return Lin({'c': x})


class Ctx:
    def __init__(self, spell, calcs, rank, level):
        self.dv = {d.get('name'): d.get('values', []) for d in spell.get('DataValues', [])}
        self.effects = spell.get('mEffectAmount', [])
        self.calcs, self.rank, self.level = calcs, rank, level

    def dataval(self, name):
        vals = self.dv.get(name)
        if not vals:
            return 0.0
        return vals[min(self.rank, len(vals) - 1)]


def stat_key(part):
    stat = STATS.get(part.get('mStat', 0))
    if stat is None:
        unsupported['stat_%s' % part.get('mStat')] = unsupported.get('stat_%s' % part.get('mStat'), 0) + 1
        return None
    pre = STAT_FORMULA.get(part.get('mStatFormula', 0), '')
    return pre + stat[0].upper() + stat[1:] if pre else stat


def ev_part(p, ctx, depth=0):
    if depth > 20 or not isinstance(p, dict):
        return C(0)
    t = p.get('__type', '')
    if t == 'NamedDataValueCalculationPart':
        return C(ctx.dataval(p.get('mDataValue')))
    if t == 'NumberCalculationPart':
        return C(p.get('mNumber', 0))
    if t == 'EffectValueCalculationPart':
        i = p.get('mEffectIndex', 1) - 1
        if 0 <= i < len(ctx.effects):
            v = ctx.effects[i].get('value', [])
            return C(v[min(ctx.rank, len(v) - 1)] if v else 0)
        return C(0)
    if t in ('StatByCoefficientCalculationPart', 'StatByNamedDataValueCalculationPart', 'StatBySubPartCalculationPart'):
        if t == 'StatByCoefficientCalculationPart':
            coef = p.get('mCoefficient', 0)
        elif t == 'StatByNamedDataValueCalculationPart':
            coef = ctx.dataval(p.get('mDataValue'))
        else:
            sub = ev_part(p.get('mSubpart'), ctx, depth + 1)
            coef = sub.get('c', 0)
        k = stat_key(p)
        return Lin({k: coef}) if k else C(0)
    if t == 'ByCharLevelInterpolationCalculationPart':
        a, b = p.get('mStartValue', 0), p.get('mEndValue', 0)
        return C(a + (b - a) * (ctx.level - 1) / 17)
    if t == 'ByCharLevelFormulaCalculationPart':
        vals = p.get('mValues', [])
        return C(vals[min(ctx.level, len(vals) - 1)] if vals else 0)
    if t == 'ByCharLevelBreakpointsCalculationPart':
        v = p.get('mLevel1Value', 0)
        per = p.get('{02deb550}', 0)  # initial bonus per level (hashed field)
        bps = sorted(p.get('mBreakpoints', []), key=lambda b: b.get('mLevel', 0))
        for lvl in range(2, ctx.level + 1):
            for b in bps:
                if b.get('mLevel') == lvl:
                    v += b.get('{d5fd07ed}', 0)  # one-time bonus at level
                    per = b.get('mAdditionalBonusAtThisLevel', b.get('{57fdc438}', per))
            v += per
        return C(v)
    if t == 'SumOfSubPartsCalculationPart' or t == 'ClampSubPartsCalculationPart':
        r = C(0)
        for s in p.get('mSubparts', []):
            r = r + ev_part(s, ctx, depth + 1)
        return r
    if t == 'ProductOfSubPartsCalculationPart':
        a, b = ev_part(p.get('mPart1'), ctx, depth + 1), ev_part(p.get('mPart2'), ctx, depth + 1)
        if a.const_only():
            return b.scale(a.get('c', 0))
        if b.const_only():
            return a.scale(b.get('c', 0))
        unsupported['product_nonlinear'] = unsupported.get('product_nonlinear', 0) + 1
        return C(0)
    if 'mSpellCalculationKey' in p:  # reference to another calculation
        return ev_calc(p['mSpellCalculationKey'], ctx, depth + 1)
    unsupported[t] = unsupported.get(t, 0) + 1
    return C(0)


def ev_calc(name, ctx, depth=0):
    calc = ctx.calcs.get(name)
    if not calc or depth > 20:
        return None
    t = calc.get('__type')
    if t == 'GameCalculationModified':
        base = ev_calc(calc.get('mModifiedGameCalculation'), ctx, depth + 1)
        mult = ev_part(calc.get('mMultiplier'), ctx, depth + 1) if calc.get('mMultiplier') else C(1)
        return base.scale(mult.get('c', 1)) if base is not None else None
    if t == 'GameCalculationConditional':
        return ev_calc(calc.get('mDefaultGameCalculation'), ctx, depth + 1)
    r = C(0)
    for part in calc.get('mFormulaParts', []):
        r = r + ev_part(part, ctx, depth + 1)
    if calc.get('mMultiplier'):
        r = r.scale(ev_part(calc['mMultiplier'], ctx, depth + 1).get('c', 1))
    return r


DMG_TAG = re.compile(r'<(physical|magic|true)Damage>(.*?)</\1Damage>', re.S | re.I)
NON_CHAMP = re.compile(r'monster|minion|creep|jungle|structure|turret|epic|clone|pet', re.I)
CALC_REF = re.compile(r'@([A-Za-z0-9_{}]+)(?:\*[\d.]+)?@')


def ref_value(lin, level):
    """Rough size used to pick the main damage calc of a spell."""
    return lin.get('c', 0) + 100 * sum(v for k, v in lin.items() if k != 'c')


def cooldown(spell, siblings, rank):
    """Cooldown at rank; some spells keep it on a sibling spell object of the same ability."""
    for sp in [spell] + siblings:
        cds = sp.get('cooldownTime') or []
        if cds and max(cds) > 0:
            return round(cds[min(rank, len(cds) - 1)], 2)
    return None


def spell_damage(spell, tooltip, level, slot, siblings=()):
    calcs = spell.get('mSpellCalculations', {})
    rank = ranks_at(level)[slot]
    if rank == 0:
        return None
    ctx = Ctx(spell, calcs, rank, level)
    best = None
    for dtype, inner in DMG_TAG.findall(tooltip or ''):
        for name in CALC_REF.findall(inner):
            calc = calcs.get(name)
            if not calc or calc.get('mDisplayAsPercent'):
                continue  # % of target health etc. – not modelled
            lin = ev_calc(name, ctx)
            if lin is None:
                continue
            if NON_CHAMP.search(name):
                continue  # damage vs monsters/minions/structures
            # take the FIRST damage value in the tooltip: it is the normal hit;
            # later ones are usually max-charge / max-stack / total-channel values
            if ref_value(lin, level) > 0:
                best = (0, dtype.lower(), lin)
                break
        if best:
            break
    if not best:
        return None
    cd = cooldown(spell, list(siblings), rank)
    f = {k: round(v, 4) for k, v in best[2].items() if abs(v) > 1e-9}
    return {'type': best[1], 'cd': cd, 'f': f}


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    cache = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '.cache')
    os.makedirs(cache, exist_ok=True)
    version = fetch(f'{DD}/api/versions.json', cache, 'versions.json')[0]
    champs = fetch(f'{DD}/cdn/{version}/data/en_US/champion.json', cache, f'champion-{version}.json')['data']
    strings = fetch(f'{CD}/game/en_us/data/menu/en_us/lol.stringtable.json', cache, 'stringtable.json')['entries']
    strings = {k.lower(): v for k, v in strings.items()}

    out, missing = {}, []
    for cid in sorted(champs):
        low = cid.lower()
        try:
            data = fetch(f'{CD}/game/data/characters/{low}/{low}.bin.json', cache, f'{low}.bin.json')
        except Exception as e:  # noqa: BLE001
            missing.append(f'{cid} ({e})')
            continue
        root = next((v for k, v in data.items() if k.lower().endswith('characterrecords/root')), {})
        paths = root.get('spells', [])[:4]
        entry = {}
        for slot, path in zip('QWER', paths):
            obj = data.get(path) or {}
            spell = obj.get('mSpell', {})
            keys = spell.get('mClientData', {}).get('mTooltipData', {}).get('mLocKeys', {})
            tip = strings.get((keys.get('keyTooltip') or f"Spell_{obj.get('mScriptName', '')}_Tooltip").lower(), '')
            folder = path.rsplit('/', 1)[0] + '/'
            siblings = [v.get('mSpell', {}) for k, v in data.items()
                        if k.startswith(folder) and k != path and isinstance(v, dict) and 'mSpell' in v]
            for level in LEVELS:
                d = spell_damage(spell, tip, level, slot, siblings)
                if d:
                    entry.setdefault(str(level), []).append({'slot': slot, **d})
        if not entry:
            missing.append(f'{cid} (no damage spells parsed)')
        out[cid] = entry

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump({'version': version, 'champions': out}, f, separators=(',', ':'))
    print(f'patch {version}: {len(out)} champions written to {os.path.normpath(OUT)}')
    print('missing/empty:', missing)
    print('unsupported parts:', unsupported)


if __name__ == '__main__':
    main()

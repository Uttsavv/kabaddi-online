import csv, json, sys
MAP = {'raid_dubki':'raider_dubki','raid_bonus':'raider_bonus','raid_hand_touch':'raider_hand_touch','raid_touch_point':'raider_hand_touch','raid_running_hand_touch':'raider_running_touch','raid_turning_hand_touch':'raider_turning_touch','raid_toe_touch':'raider_toe_touch','raid_toe_touch_double':'raider_toe_touch','raid_toe_touch_reverse':'raider_toe_touch','raid_side_kick':'raider_side_kick','raid_back_kick':'raider_back_kick','raid_scorpion_kick':'raider_scorpion','raid_frog_jump':'raider_frog_jump','raid_lion_jump':'raider_lion_jump','raid_jump_escape':'raider_lion_jump','raid_escape_reach':'raider_escape','raider_feint':'raider_feint','def_ankle_hold':'def_ankle_hold','def_thigh_hold':'def_thigh_hold','def_thigh_dive':'def_thigh_dive','def_waist_hold':'def_waist_hold','def_block':'def_block','def_dash':'def_dash','def_chain_close':'def_chain_close','def_chain_tackle':'def_chain_close','def_tackle':'def_chain_close','def_super_tackle':'def_chain_close','react_dejected':'react_dejected','cel_moustache_twirl':'cel_taunt','cel_taunt':'cel_taunt','cel_tear_book':'cel_tear_book','cel_title_dance':'cel_win','cel_thigh_slap_roar':'cel_super_raid','raid_super_raid':'cel_super_raid'}
# super raid is a raid outcome; better under its own group rather than a celebration
MAP['raid_super_raid'] = 'raid_super_raid'
MAP['def_tackle'] = 'def_tackle'; MAP['def_super_tackle'] = 'def_super_tackle'
rows = list(csv.DictReader(open(sys.argv[1])))
out = []
for r in rows:
    vid = r['video_id']
    t = lambda k: float(r[k]) if r[k] else 0
    who = r['player'] or ''
    name = r['move_name'] or r['move_id']
    title = (who + ' · ' if who else '') + name + (f" ({r['outcome']})" if r['outcome'] and r['outcome'] != 'success' else '')
    out.append({'slot': MAP.get(r['move_id'], r['move_id']), 'move': r['move_id'], 'title': title, 'vid': vid, 'start': t('start_s'), 'end': t('end_s'),
      'check': 'eye' if r['verified'] == 'y' else 'captions', 'note': r['commentary_quote'], 'ch': r['channel'], 'inst': r['instance_id'], 'id': r['clip_id'],
      'angle': r['camera_angle'], 'replay': r['is_replay'] == 'y', 'outcome': r['outcome'], 'sit': r['situation'], 'url': r['video_url'], 'db': 1})
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'))
print(len(out), len({o['slot'] for o in out}))

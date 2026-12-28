"""Which captured seconds feed which act. Frames are at 30 Hz. `dir` is measured from the travel, reach or facing named by `aim`."""

RUNS = ['127_03', '127_04', '127_05', '127_06', '127_07', '127_08', '127_09', '127_10', '127_11', '127_12', '127_13', '127_14', '127_15', '127_16',
        '127_17', '127_18', '127_19', '128_02', '128_03', '128_05', '128_06', '128_07', '128_08',
        '16_08', '16_35', '16_37', '16_39', '16_41', '16_43', '16_48', '16_49', '16_51', '16_52', '16_53', '16_54', '16_55', '16_57',
        '143_01', '143_02', '143_03', '143_04', '143_42', '141_01', '141_02', '141_03', '141_34', '09_01', '09_02', '09_04', '09_06',
        '77_12', '77_13']
CYCLES = ['127_06', '127_07', '127_08', '143_01', '141_01', '78_12', '78_08', '16_55']
COURT = ['78_01', '78_02', '78_03', '78_04', '78_05', '78_06', '78_07', '78_08', '78_09', '78_10', '78_12', '78_13', '78_14', '78_15', '78_16', '78_17',
         '78_18', '78_19', '78_20', '78_21', '78_32', '78_33', '78_34', '78_35']
GUARD = ['78_24', '78_25', '78_26', '78_27', '78_28', '78_29', '78_30']
STYLES = {
    'PendulumHands': {'FW': 700, 'BW': 700, 'SW': 1000, 'FR': 700, 'BR': 800, 'SR': 1300},
    'OnToesCrouched': {'FW': 700, 'BW': 600, 'SW': 700, 'FR': 600, 'BR': 700, 'SR': 900},
}
SAD = [('Depressed_FW', 'FW', 420)]
MOPE = [('82_10', 0, 141), ('91_13', 60, 620), ('111_14', 0, 322)]
PROWL = [('142_22', 60, 1290)]
SPAR = [('13_17', 90, 560), ('13_17', 640, 1090), ('17_10', 0, 180), ('17_10', 220, 520), ('14_01', 600, 700)]
GAITS = [('Crouched_FW', 'fwd', 0.7), ('OnToesCrouched_FR', 'fwd', 1.4), ('Rushed_FR', 'fwd', 2.6), ('Male2_C3_Run', 'fwd', 3.7), ('127_08', 'run', 4.8), ('143_01', 'run', 6.9),
         ('OnToesCrouched_SW', 'side', 0.6), ('Crouched_SR', 'side', 1.3), ('Rushed_SR', 'side', 1.9),
         ('Crouched_BW', 'back', 0.55), ('Crouched_BR', 'back', 1.1), ('Rushed_BR', 'back', 1.7), ('Male1_C07_RunBack', 'back', 3)]
STANCE = [('140_06', 126, 700), ('140_07', 126, 700)]


def c(act, take, start, hit, end, aim='face', **k):
    return dict(act=act, take=take, start=start, hit=hit, end=end, aim=aim, **k)


BR = 274

ACTIONS = [
    c('strike', '124_13', 148, 158, 174, 'handR', style='lunge low'),
    c('strike', '124_13', 62, 72, 88, 'handR', style='lunge low'),
    c('strike', '124_02', 256, 266, 280, 'handR', style='lunge'),
    c('strike', '14_01', 936, 946, 960, 'hand', style='jab'),
    c('strike', '15_13', 563, 572, 585, 'hand', style='jab'),
    c('strike', '15_13', 2104, 2113, 2126, 'hand', style='jab'),
    c('strike', '144_28', 262, 273, 292, 'hand', style='low'),
    c('strike', '144_28', 466, 477, 494, 'hand', style='turn'),
    c('strike', '13_17', 597, 607, 620, 'hand', style='low lunge'),
    c('strike', '135_09', 65, 76, 92, 'hand', style='lunge jab'),
    c('strike', '144_24', 306, 320, 338, 'hand', style='low'),
    c('strike', '135_04', 83, 93, 108, 'foot', style='front'),
    c('strike', '135_04', 193, 202, 216, 'foot', style='front'),
    c('strike', '135_11', 76, 86, 102, 'foot', style='side'),
    c('strike', '135_11', 316, 326, 342, 'foot', style='side'),
    c('strike', '135_07', 20, 29, 44, 'foot', style='round'),
    c('strike', '141_14', 81, 89, 98, 'foot', style='low'),
    c('strike', '74_04', 34, 42, 56, 'foot', style='low'),
    c('strike', '74_05', 36, 45, 60, 'foot', style='low'),
    c('strike', '75_16', 51, 60, 70, 'foot', style='flying'),

    c('strike', '13_17', 1106, 1118, 1132, 'hand', style='lunge jab'),
    c('strike', '14_01', 694, 705, 716, 'hand', style='low'),
    c('strike', '14_01', 730, 741, 752, 'hand', style='low'),
    c('strike', '17_10', 202, 213, 228, 'hand', style='jab'),
    c('strike', '17_10', 528, 541, 556, 'hand', style='low lunge'),
    c('strike', '90_05', 58, 69, 84, 'foot', style='flying'),
    c('strike', '90_06', 97, 107, 122, 'foot', style='flying'),
    c('strike', '90_07', 164, 175, 190, 'foot', style='flying'),
    c('strike', '87_01', 51, 61, 80, 'foot', style='whirl'),
    c('strike', '88_06', 10, 20, 32, 'foot', style='whirl'),
    c('strike', '10_05', 70, 80, 92, 'foot', style='low'),
    c('strike', '144_05', 30, 42, 56, 'foot', style='front'),
    c('strike', '144_05', 128, 141, 158, 'foot', style='front'),

    c('dodge', '78_20', 12, 20, 34, 'travel'),
    c('dodge', '78_21', 10, 17, 30, 'travel'),
    c('dodge', '78_15', 2, 8, 22, 'travel'),
    c('dodge', '78_19', 8, 15, 30, 'travel'),
    c('dodge', '78_29', 2, 8, 20, 'travel'),
    c('dodge', '78_27', 18, 26, 42, 'travel'),
    c('dodge', '83_05', 26, 46, 68, 'travel'),
    c('dodge', '143_07', 28, 40, 54, 'travel'),
    c('dodge', '78_28', 28, 36, 50, 'travel', style='back'),
    c('dodge', 'Male1_C06_StandToRunBack', 130, 141, 153, 'travel', style='back'),
    c('dodge', 'Male2_E6_QuickRetreat', 84, 91, 104, 'travel', style='back'),
    c('dodge', 'Male1_C24_QuickSideStepLeft', 33, 45, 60, 'travel'),
    c('dodge', 'Male1_C25_QuickSideStepRight', 36, 47, 64, 'travel'),
    c('dodge', 'Male2_C24_QuickSidestepLeft', 7, 15, 28, 'travel'),
    c('dodge', 'Male2_C25_QuickSidestepRight', 7, 15, 28, 'travel'),
    c('dodge', '78_13', 2, 9, 32, 'travel', style='spin'),
    c('dodge', '78_14', 2, 9, 28, 'travel', style='spin'),
    c('dodge', '78_17', 4, 12, 32, 'travel', style='spin'),

    c('leap', '127_25', 12, 24, 40, 'travel'),
    c('leap', '49_04', 34, 46, 60, 'travel'),
    c('leap', '49_05', 6, 18, 33, 'travel'),
    c('leap', '75_03', 17, 25, 36, 'travel'),
    c('leap', '127_33', 18, 30, 44, 'travel'),
    c('leap', 'Male1_C20_Run2Jump2Walk', 24, 40, 58, 'travel'),
    c('leap', 'Male1_C19_Run2Hop2Walk', 13, 23, 36, 'travel'),

    c('slide', '90_18', 19, 30, 34, 'face', then=('127_23', 35, 56), style='feet'),
    c('slide', '127_29', 11, 20, 34, 'travel', style='duck'),
    c('slide', '128_04', 14, 23, 33, 'travel', style='duck'),

    c('charge', '118_01', 46, 60, 97, loop=True),
    c('charge', '144_24', 584, 600, 612, loop=True),

    c('windup', '118_01', 40, 84, 98, loop=True),
    c('windup', '75_15', 22, 31, 32, loop=True),
    c('windup', '127_31', 28, 44, 48, loop=True),
    c('windup', '124_11', 176, 188, 192, loop=True),

    c('tackle', '90_16', 99, 108, 122, 'reach', style='ankle'),
    c('tackle', '127_23', 9, 19, 24, 'travel', style='ankle'),
    c('tackle', '127_24', 9, 19, 24, 'travel', style='ankle'),
    c('tackle', '127_37', 46, 57, 70, 'travel', style='thigh'),
    c('tackle', '128_04', 13, 22, 32, 'travel', style='thigh'),
    c('tackle', '82_06', 28, 46, 70, 'travel', style='thigh'),
    c('tackle', '78_16', 9, 19, 30, 'travel', style='waist'),
    c('tackle', '78_18', 12, 22, 33, 'travel', style='waist'),
    c('tackle', '127_37', 44, 53, 62, 'travel', style='waist'),
    c('tackle', '127_20', 20, 28, 42, 'face', style='block'),
    c('tackle', '78_25', 21, 30, 44, 'face', style='block'),
    c('tackle', '78_24', 27, 34, 48, 'face', style='block'),
    c('tackle', '78_32', 6, 18, 34, 'travel', style='dash'),
    c('tackle', '143_03', 35, 46, 57, 'travel', style='dash'),
    c('tackle', '78_33', 0, 10, 20, 'travel', style='dash'),
    c('tackle', '90_16', 97, 107, 120, 'reach', style='dash'),

    c('whiff', '127_23', 19, 30, 58, 'travel', style='low'),
    c('whiff', '128_10', 21, 34, 72, 'travel', style='low'),
    c('whiff', '90_16', 107, 114, 120, 'reach', then=('140_01', 60, 128), style='flat'),
    c('whiff', '90_16', 105, 114, 119, 'reach', then=('Male2_A10_LieToCrouch', 40, 90), style='flat'),
    c('whiff', '127_37', 53, 57, 84, 'travel', style='mid'),
    c('whiff', '78_18', 20, 26, 46, 'travel', style='mid'),
    c('whiff', '127_05', 0, 0, 0, 'travel', auto='stop', style='high'),
    c('whiff', '127_19', 14, 28, 46, 'travel', style='high'),
    c('whiff', '143_02', 8, 18, 34, 'travel', style='high'),

    c('hold', '82_06', 84, 100, 235, 'face', loop=True, style='thigh'),
    c('hold', '81_05', 96, 110, 300, 'face', loop=True, style='waist'),
    c('hold', '81_06', 104, 120, 300, 'face', loop=True, style='high'),
    c('hold', '82_07', 100, 120, 290, 'face', loop=True, style='waist'),
    c('hold', '90_16', 116, 122, 178, 'reach', loop=True, style='ankle'),
    c('hold', '140_01', 0, 10, 45, 'reach', loop=True, style='ankle'),

    c('struggle', '18_03', 54, 60, 146, 'travel', loop=True),
    c('struggle', '18_05', 56, 62, 108, 'travel', loop=True),
    c('struggle', '18_04', 60, 66, 140, 'travel', loop=True),

    c('fall', 'Male2_A8_CrouchToLie', 46, 74, 90, 'reach', style='hands'),
    c('crawl', '111_03', 146, 152, 292, 'travel', loop=True, style='knees'),
    c('crawl', '140_01', 0, 5, 45, 'reach', loop=True, style='flat'),
    c('crawl', '139_16', 0, 5, 40, 'reach', loop=True, style='flat'),

    c('grapple', '111_03', 100, 110, 146, 'face', loop=True, style='kneel'),
    c('grapple', '77_17', 72, 84, 110, 'face', loop=True, style='kneel'),
    c('grapple', '111_06', 84, 100, 160, 'face', loop=True, style='sit'),
    c('grapple', '140_01', 0, 10, 45, 'reach', loop=True, style='lie'),
    c('grapple', '90_16', 116, 122, 178, 'reach', loop=True, style='lie'),

    c('burst', '75_09', 34, 43, 60),
    c('burst', '127_31', 88, 96, 122),
    c('burst', '124_07', 252, 272, 300),
    c('burst', 'Male1_C27_CrouchToRun', 34, 48, 62),
    c('burst', 'Male2_C27_CrouchToRun', 21, 34, 50),
    c('burst', 'Male2_D6_ReadyToRun', 24, 36, 54),

    c('blown', '90_18', 18, 33, 46, 'travel', dir=3.1416, style='flat', lie='supine'),
    c('blown', '90_17', 87, 106, 122, 'travel', dir=3.1416, style='flat', lie='supine'),
    c('blown', '90_12', 117, 142, 158, 'travel', dir=3.1416, style='flip', lie='supine'),
    c('blown', '90_13', 127, 149, 168, 'travel', dir=3.1416, style='flip', lie='prone'),

    c('blown', '76_11', 20, 60, 72, 'travel', dir=3.1416, then=('90_18', 21, 50), style='stumble', lie='supine', hit2=46),
    c('blown', '90_01', 86, 120, 138, 'travel', dir=3.1416, then=('140_01', 20, 34), style='roll', lie='prone'),
    c('blown', '90_19', 156, 180, 192, 'travel', dir=3.1416, then=('140_01', 20, 34), style='flip', lie='prone'),
    c('blown', '87_05', 6, 21, 24, 'travel', then=('90_18', 23, 50), style='wheel', lie='supine'),
    c('blown', '85_15', 216, 244, 258, 'travel', then=('90_18', 32, 50), style='wheel', lie='supine'),

    c('stagger', '127_37', 60, 65, 84, 'travel'),
    c('stagger', '78_18', 24, 28, 44, 'travel'),
    c('stagger', '78_28', 4, 9, 30, 'travel'),
    c('stagger', '19_03', 84, 92, 128, 'travel'),

    c('down', '140_08', 0, 5, 30, loop=True, lie='supine'),
    c('down', '113_08', 230, 240, 290, loop=True, lie='supine'),
    c('down', '140_01', 0, 5, 36, loop=True, lie='prone'),
    c('down', '139_16', 0, 5, 34, loop=True, lie='prone'),

    c('rise', '127_23', 34, 45, 58, lie='supine'),
    c('rise', '128_10', 41, 56, 74, lie='supine'),
    c('rise', '113_08', 322, 370, 402, lie='supine'),
    c('rise', '140_01', 64, 100, 128, lie='prone'),
    c('rise', '139_16', 50, 80, 108, lie='prone'),
    c('rise', 'Male2_A10_LieToCrouch', 36, 60, 90, lie='prone'),

    c('pinned', '140_03', 0, 10, 60, loop=True, lie='prone'),
    c('pinned', '140_01', 20, 30, 64, loop=True, lie='prone'),

    c('awaken', '118_01', 60, 97, 98, then=('113_23', 58, 140)),
    c('awaken', '118_01', 60, 97, 98, then=('22_16', 36, 54)),

    c('celebrate', '79_69', 24, 40, 74, style='roar'),
    c('celebrate', '79_69', 74, 102, 134, style='roar'),
    c('celebrate', '80_43', 28, 50, 214, style='clap'),
    c('celebrate', '56_03', 278, 296, 370, style='aloft'),
    c('celebrate', '14_08', 58, 116, 160, style='jump'),
    c('celebrate', '14_08', 180, 214, 262, style='jump'),

    c('dejected', '79_71', 20, 40, 112, style='face'),
    c('dejected', '79_71', 112, 150, 250, style='bent'),
    c('dejected', '74_12', 24, 44, 75, style='squat'),
    c('dejected', 'Akimbo_ID', 300, 320, 560, loop=True, style='hips'),
    c('dejected', 'Heavyset_ID', 260, 280, 560, loop=True, style='hips'),
    c('dejected', 'Depressed_ID', 300, 320, 560, loop=True),

    c('ready', '140_06', 130, 150, 500, loop=True),
    c('ready', '140_07', 130, 150, 500, loop=True),

    c('bench', 'ArmsFolded_ID', 300, 320, 560, loop=True),
    c('bench', 'Akimbo_ID', 300, 320, 560, loop=True),
    c('bench', 'ArmsBehindBack_ID', 300, 320, 560, loop=True),
]

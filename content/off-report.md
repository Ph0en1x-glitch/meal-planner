# Open Food Facts cross-check

Checked 287, matched 255, unmatched 32, errors 0, skipped (composite) 86. Flagged 171.

Flag rule: kcal diff > 25%, or protein/fat/carbs diff > 5 g/100 g, or unmatched. Values are protein/fat/carbs/kcal per 100 g or ml. OFF value is the median of matches (Data from Open Food Facts (ODbL); numbers and codes only).

| id | ours P/F/C/kcal | OFF median P/F/C/kcal | matches | OFF codes | resolution |
|---|---|---|---|---|---|
| allspice | 6/8.7/45/263 | unmatched | 0 | | no match |
| bay_leaves | 7.6/8.4/48/313 | unmatched | 0 | | no match |
| beef_round | 21/5/0/130 | unmatched | 0 | | no match |
| canned_chickpeas | 7/2.5/15/120 | unmatched | 0 | | no match |
| canned_corn | 2.8/1.2/15/85 | unmatched | 0 | | no match |
| canned_mushrooms | 2/0.3/2/22 | unmatched | 0 | | no match |
| canned_peas | 5/0.4/10/65 | unmatched | 0 | | no match |
| canned_pineapple | 0.4/0.1/15/62 | unmatched | 0 | | no match |
| canned_red_beans | 8/0.5/14/100 | unmatched | 0 | | no match |
| chopped_tomatoes | 1.2/0.2/4/22 | unmatched | 0 | | no match |
| cooking_cream | 2.8/12/4/130 | unmatched | 0 | | no match |
| emmental | 28/30/0/380 | unmatched | 0 | | no match |
| frozen_corn | 3/1.2/19/95 | unmatched | 0 | | no match |
| frozen_spinach | 2.9/0.4/2/23 | unmatched | 0 | | no match |
| lingonberry_sauce | 0.3/0.2/45/185 | unmatched | 0 | | no match |
| mascarpone | 4.6/42/3.5/410 | unmatched | 0 | | no match |
| multivitamin_juice | 0.3/0/12/50 | unmatched | 0 | | no match |
| new_potatoes | 1.7/0.1/15/70 | unmatched | 0 | | no match |
| olomoucke_tvaruzky | 30/0.6/0/125 | unmatched | 0 | | no match |
| pollock_fillet | 17/0.8/0/80 | unmatched | 0 | | no match |
| poppy_seeds | 20/42/12/525 | unmatched | 0 | | no match |
| pork_neck | 17/16/0/215 | unmatched | 0 | | no match |
| pumpkin | 1/0.1/5.2/26 | unmatched | 0 | | no match |
| rollmops | 13/12/6/180 | unmatched | 0 | | no match |
| spring_onion | 1.8/0.2/5.7/32 | unmatched | 0 | | no match |
| tomato_paste | 4.5/0.5/16/86 | unmatched | 0 | | no match |
| tvaroh_half_fat | 12/4.5/3.5/102 | unmatched | 0 | | no match |
| tvaroh_low_fat | 13/0.5/4/75 | unmatched | 0 | | no match |
| vinegar | 0/0/0/15 | unmatched | 0 | | no match |
| wheat_flour_coarse | 10/1.2/74/345 | unmatched | 0 | | no match |
| wheat_flour_semi | 10/1.2/74/345 | unmatched | 0 | | no match |
| whipping_cream | 2.2/31/3.2/300 | unmatched | 0 | | no match |
| fruit_tea | 0/0/0/1 | 0/0/22.6/112.5 | 2 | 0850104425113, 0020700440012 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| ground_coffee | 0/0/0/2 | 1.4/5.7/7.7/76.4 | 2 | 9310631617968, 0680611906849 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| bell_pepper | 1/0.3/6/31 | 6.3/28/53/498 | 1 | 8595606204454 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| chili_pepper | 1.9/0.4/9/40 | 7.1/29.5/54.2/513.7 | 2 | 9310015251887, 9310988013802 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dill | 3.5/1.1/7/43 | 6/32/51/527.7 | 1 | 8595606211025 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| lemon | 1.1/0.3/9/29 | 2.7/0/45.1/345 | 5 | 0043000081457, 0850001791229, 0850001791243, 0085239055830, 0070870007447 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| strawberries | 0.7/0.3/7.7/32 | 6/8.2/56/367 | 5 | 8595081570747, 8595674660695, 8594184293348, 8595685218830, 8595564520580 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| plums | 0.7/0.3/11/46 | 7.1/6.8/71/395 | 2 | 8596299012425, 8594182670011 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| raspberries | 1.2/0.7/12/52 | 10.4/14.3/59.5/403.5 | 2 | 8594172181633, 8595564520658 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| apple | 0.3/0.2/14/52 | 1.7/0/80/361 | 1 | 8595685228730 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| chives | 3.3/0.7/4.4/30 | 3.9/16.5/3.5/187 | 3 | 4262475274638, 8594009063514, 8595121832576 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cauliflower | 1.9/0.3/3/25 | 9.5/12/1.9/153.5 | 1 | 8595686300527 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| wine_vinegar | 0/0/0.5/18 | 0/0/0/100 | 5 | 0070670002901, 0041220336159, 0646670316685, 0041224763227, 0041498255053 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| basil | 3.2/0.6/2.7/23 | 0/12.5/0/125 | 3 | 0021985220313, 0640484002314, 0078742230047 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| black_beans | 7/0.5/14/90 | 19.6/35.7/7.1/429 | 1 | 6901012061956 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| grapes | 0.7/0.2/18/69 | 0/0/82.1/321 | 5 | 0857983004453, 0857983004385, 0075450008463, 0041303031308, 0085239040096 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| canned_peaches | 0.5/0/16/65 | 0/0/76.7/300 | 5 | 0089036422550, 0012142369617, 0089036312554, 0089036602976, 0094379481249 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| zucchini | 1.2/0.3/3/17 | 1.6/3.9/5.9/69 | 1 | 05620126 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| blueberries | 0.7/0.3/14/57 | 4.3/8.2/34.3/229 | 5 | 0018894462491, 0085239261002, 0810882010833, 0072030023687, 0850054008138 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| canned_tuna | 26/1/0/115 | 24/0.7/0/434 | 1 | 8588002218408 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| corn_grits | 7.5/1.5/76/355 | 20.8/0/250/1080 | 1 | 0039153190054 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| eggplant | 1/0.2/4.5/25 | 2.5/1.9/11/76 | 1 | 0459960007985 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| cabbage | 1.3/0.1/4.5/25 | 3.2/3.2/7.1/72 | 2 | 6264733233928, 8595627323295 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| fresh_yeast | 12/0.4/8/90 | 7.4/3.7/26.3/200 | 3 | 0079706021428, 0079706022326, 0079706022067 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| garlic | 6.4/0.5/33/149 | 8/12/45.6/320 | 5 | 0070038589822, 0020038006041, 0052100323589, 0075450098914, 0052100012063 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| sauerkraut | 1.2/0.1/4/21 | 0/0/11.1/44.4 | 5 | 0021130337019, 4770583218302, 0031500008241, 0041250967118, 0011194340414 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| sweet_potato | 1.6/0.1/20/86 | 2.9/5.7/30/179 | 5 | 0886926203301, 0813652010095, 0713733880633, 0027700679060, 0812071035597 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| apple_cider_vinegar | 0/0/0.9/18 | 0/0/0/0 | 5 | 0070253287640, 0007789040984, 0076864025763, 0046567004945, 0002362708061 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| baking_powder | 0/0/28/112 | 0/0/0/0 | 5 | 0019900003318, 0041220821099, 0038259125960, 0842798102258, 0299014000490 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| black_pepper | 10/3.3/38/250 | 0/0/0/0 | 3 | 0078742230320, 0055270955970, 0812125006313 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| black_pepper_whole | 10/3.3/38/250 | 0/0/0/0 | 3 | 4099100105933, 0619309101112, 0041498122379 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| black_tea | 0/0/0/1 | 0/0/0/0 | 5 | 0041130310751, 0075450060485, 0098487301468, 0075450060454, 0075450060430 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| chamomile_tea | 0/0/0/1 | 0/0/0/0 | 5 | 0075450060317, 0070784392585, 0041190045006, 0628240201171, 0075450138528 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| cinnamon | 4/1.2/55/247 | 0/0/0/0 | 3 | 0011150939829, 0855269003480, 0071692000463 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| cloves | 6/13/35/274 | 0/0/0/0 | 1 | 0066200911928 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| curry_powder | 14/14/40/325 | 0/0/0/0 | 5 | 0041512141751, 4891049888126, 0776455301503, 9339209002364, 0078742145563 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| garlic_powder | 17/0.7/66/331 | 0/0/0/0 | 3 | 0026662551384, 0760695573196, 9313652029864 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| green_tea | 0/0/0/1 | 0/0/0/0 | 5 | 0850033278781, 0021140121776, 8901747002697, 0070784392547, 0018894340294 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| horseradish | 1.2/0.6/10/50 | 0/0/20/100 | 5 | 0046567004358, 0074680000704, 0799055653612, 0021062023455, 0831049009101 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| nutmeg | 6/36/28/525 | 0/0/0/0 | 1 | 0714444002352 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| parsley | 3/0.8/6/36 | 0/0/0/0 | 5 | 0725677611112, 0026662112486, 0725677812465, 0041313018481, 9400574005318 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| smoked_paprika | 14/13/20/280 | 0/0/0/0 | 5 | 0725677225074, 04029612, 0087822198061, 0041190079827, 0604485014561 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| veg_seasoning | 6/1/30/150 | 0/0/0/0 | 5 | 0754496740000, 0008582001129, 0052100050027, 0052100147789, 6952395703827 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| worcestershire_sauce | 0/0/19/78 | 0/0/20/0 | 5 | 0007203673076, 0049705020975, 0760756156290, 0032982560579, 0085239029480 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| sweet_paprika | 14/13/20/280 | 0/0/0/1.3 | 4 | 0877300001248, 20003807, 9313652028720, 0087822198481 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| sesame_seeds | 18/50/12/573 | 0/0/0/5 | 5 | 0822486110253, 0085981310416, 0696430012357, 0700029104054, 0741643039544 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| bouillon_beef | 10/20/25/320 | 0.1/0.3/0.2/4 | 1 | 8592061077487 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| chili_flakes | 12/14/30/282 | 0.2/0.1/1.2/6.1 | 2 | 04022318, 0052100053264 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| raspberry_syrup | 0/0/70/280 | 0/0/7.2/29.6 | 5 | 9322033000057, 4088700120521, 9300675052955, 9345905008906, 9315251902661 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| coriander_ground | 12/18/25/298 | 0/50/0/50 | 2 | 0033844002039, 0016291441866 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| white_beans_dried | 21/1.5/45/300 | 4/0.8/8.6/65.8 | 2 | 3083681145755, 0036800113367 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cherry_tomato | 0.9/0.2/3.9/18 | 1/0.2/4/31 | 1 | 8594192221371 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| tomato | 0.9/0.2/3.9/18 | 1.2/0.2/4.6/31 | 5 | 8594063295340, 8590421060995, 8590421066812, 8594192221371, 8590421049358 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| peaches | 0.9/0.3/10/39 | 0.3/0/15.8/67 | 2 | 8594012792654, 8594008331195 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| caraway | 20/15/30/333 | 2.5/2/18/95 | 2 | 0016291441088, 0076489025148 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| white_wine_cooking | 0.1/0/3/25 | 0/0/0/41.7 | 2 | 0041331037891, 0075640000055 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| chickpeas_dried | 19/6/49/360 | 7.8/2.5/15/127 | 1 | 8590421060667 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| rosemary | 5/15/45/331 | 10.7/4.5/16.7/125 | 5 | 0663836011369, 0205636606378, 0184057000036, 0011110035615, 0720379531232 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| potatoes | 2/0.1/17/77 | 5/5.8/11.2/123 | 4 | 8594025710188, 8595627323295, 4049727019151, 8594035226822 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| ginger | 1.8/0.8/18/80 | 0.3/0/7.9/32.3 | 3 | 8588006021189, 8594404025384, 8590421039212 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| beef_chuck | 20/8/0/150 | 17/19.5/0/239 | 5 | 0221051216701, 0211585214243, 0072545050048, 0076338474042, 0658761358023 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| iceberg_lettuce | 0.9/0.1/2.3/14 | 1.4/0/4.2/22.2 | 1 | 0030223010098 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| thyme | 9/7.4/45/276 | 3.5/3.5/15.4/115 | 2 | 0663836011383, 0030223023258 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| salmon_fillet | 20/13/0/200 | 17.7/2.2/0/88 | 5 | 0099990001628, 0754441050604, 0075391029428, 0041497045457, 4088700221631 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| fish_sauce | 5/0/4/35 | 6.7/0/6.7/53.3 | 5 | 6111254878360, 8850213807512, 4088700029411, 0816125000050, 8850620003019 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| turmeric | 9.7/3.3/60/312 | 7.1/7.1/28.6/157.1 | 2 | 0812122016810, 45454646 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| mushrooms | 3.1/0.3/3.3/22 | 0.8/0.2/2.3/11.4 | 1 | 8590186266564 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| oregano | 9/4.3/45/265 | 10.6/10.6/63.9/138.9 | 2 | 0068208001557, 0017324002665 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| rice_brown | 7.5/2.7/74/360 | 3/1.4/32.4/200 | 5 | 0807176710081, 0017400105105, 5051379092078, 9310012035893, 0076963606054 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| leek | 1.5/0.3/14/61 | 1.5/0.3/8.2/35 | 3 | 5000169363812, 0007789028323, 00046299 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| canned_mackerel | 14/12/3/175 | 12.9/3.3/3.6/103 | 5 | 8853476000607, 4710570000107, 0649747131167, 0744994005268, 4800154013064 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| coconut_milk | 2/18/3/180 | 0.6/9.5/4/106 | 4 | 0059654180019, 8850813120042, 8850344200145, 0854385205006 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| marjoram | 13/7/40/271 | 38.3/1.6/0/167 | 1 | 0042222304955 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| shrimp | 20/1/0/95 | 12.8/0.8/0.2/59 | 3 | 4061461720735, 4061464327429, 9315822022200 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cucumber | 0.7/0.1/2.8/15 | 0.5/0/1.9/9.4 | 3 | 0888670191095, 0673992100104, 4099100113808 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| maple_syrup | 0/0.1/67/260 | 0/0/88.5/357 | 2 | 8594185450153, 8594052880328 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| green_curry_paste | 3/9/12/140 | 0/0.9/17.2/90 | 5 | 0041224872400, 0899121001399, 0031353040528, 8850367994779, 8850058007009 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dried_mushrooms | 25/3/35/270 | 23.5/0/57.1/176 | 5 | 0620383012850, 0074410560164, 0796675122160, 0074410560157, 0074410560171 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| red_cabbage | 1.4/0.2/7/31 | 0.9/0/4/20.5 | 2 | 8590421043295, 8594004562289 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| sardines | 24/14/0/220 | 19/24/0/294 | 5 | 8411157921018, 5285007521979, 8852111028402, 3859888140004, 9300462340821 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| frozen_brussels | 3.4/0.3/5/40 | 3.6/0.2/8.2/52.9 | 5 | 0070552301146, 4056489849339, 0075450298710, 3083680616041, 0036800061972 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| savoy_cabbage | 2/0.1/4.5/27 | 0.7/0/3/18.4 | 2 | 5907803901167, 0617115011908 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| greek_yogurt | 4/10/4/122 | 8.4/0.3/12/84 | 1 | 0073595693247 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| juniper | 4/16/40/330 | 10.5/12.3/4.2/228 | 3 | 0851818001105, 0850039356124, 0850016878052 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| kohlrabi | 1.7/0.1/4.8/27 | 2/0/7.1/35.3 | 5 | 0030223060901, 00730358, 0716519061509, 0717524671004, 0716519013119 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| pork_loin | 21/7/0/150 | 19.6/12.5/0/196 | 5 | 0273616815942, 0273616616815, 0273616513572, 0273616716430, 0207447207867 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| buckwheat | 13/3.4/71/343 | 8.3/1.9/43.7/241 | 4 | 8711521916153, 4740636900232, 8586019370713, 4740581102477 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cheddar | 25/33/1/403 | 12.8/13.6/28.3/287 | 1 | 2600375284159 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| celeriac | 1.5/0.3/9/42 | 1/0/6/30 | 1 | 5906013000967 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| hot_paprika | 14/13/20/280 | 14.3/13/35.4/358 | 1 | 9313652059779 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| onion | 1.1/0.1/9/40 | 1.5/0.1/10/51 | 1 | 8712924000753 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| baked_beans | 5/0.5/13/85 | 4.6/0.8/21.5/108 | 5 | 0036800283046, 0719283515063, 0028800130826, 0030034046514, 26233383 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| mozzarella | 18/17/1/228 | 21.4/21.4/5.4/285.7 | 4 | 0041318581201, 0021000054602, 0021000077380, 00637916 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| split_peas | 22/1.5/50/330 | 25.7/0/62.9/257.1 | 5 | 0715001003768, 0071187221601, 0011150040105, 0075669106714, 0041380000433 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| pork_belly | 14/35/0/375 | 11.6/24.1/0/293 | 5 | 0793072204031, 0212562405531, 0212562108913, 0843231175174, 2126159012294 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| minced_mixed | 18/18/0/230 | 19/11/0.8/181 | 3 | 4049727009312, 2890440006056, 8590421473009 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| soy_sauce | 8/0.1/5/55 | 2.8/0/13.3/66.7 | 5 | 0041390001604, 0011225105142, 6926064101436, 0015418009958, 0073209003011 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| smoked_mackerel | 19/28/0/330 | 19/21/0.9/262 | 1 | 2900772002845 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| banana | 1.1/0.3/23/89 | 3.2/3.3/15.6/105.5 | 4 | 5997536303765, 8595685218830, 8595646210248, 8594184291429 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dry_yeast | 40/7.6/20/325 | 19.4/2.1/40.6/265.8 | 2 | 8018211903517, 0037600851817 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| hermelin | 20/24/0.5/294 | 18.5/29.5/0.7/343 | 2 | 8594008276076, 8594008270050 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| bacon | 14/37/0/390 | 15.9/29.9/1.5/326.5 | 2 | 8595680003165, 8595227539591 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| pork_knuckle | 17/20/0/250 | 20.8/14.2/0.3/210 | 5 | 2118160011533, 2118163014814, 2118167011895, 2118167010553, 2602284009434 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| sunflower_seeds | 21/51/11/584 | 20/53.3/20/667 | 5 | 0026200423883, 0026200461861, 0092825015710, 0180085000000, 0822514277903 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| balsamic_vinegar | 0.5/0/17/88 | 0/0/26.7/100 | 5 | 0072431009471, 0022506002050, 8006911001947, 0030684700248, 0041415026322 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| gelatin | 86/0/0/335 | 28/0/66/378 | 1 | 3850104227516 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| tvaroh_full_fat | 10/10/3.5/145 | 15.6/12.3/2.8/163 | 1 | 9316086001697 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| avocado | 2/15/8.5/160 | 14.3/8.9/14.3/179 | 1 | 0862070000317 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| dried_apricots | 3.4/0.5/63/270 | 3.2/0.6/57/239.5 | 2 | 8590421014882, 8595016595128 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dijon_mustard | 6/4.5/6/90 | 0/0/0/100 | 5 | 0085239058497, 0070253285103, 0036800254282, 0073007109120, 0085239028452 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| tortilla_chips | 7/24/63/495 | 7.1/32.3/60.7/548.4 | 5 | 0781138713115, 0671635703293, 0821658581785, 0021900982333, 0021130293766 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| sprats | 17/32/0/360 | 17/23.6/0.7/327 | 5 | 4751001585596, 0850307000865, 4751001581482, 4061464731448, 0021143360134 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dried_cranberries | 0.1/1.4/80/325 | 0/0/85.1/350 | 5 | 0031200024473, 0030684017209, 0070253460678, 0064777815458, 0041497131822 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| coconut_flakes | 6.9/62/7/620 | 6.7/60/26.7/667 | 1 | 4800017919007 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| dried_dill | 20/4.4/40/253 | 48/8.1/1.3/272 | 1 | 4770985003445 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| dried_basil | 23/4/35/251 | 20.4/4.1/10.1/233 | 5 | 5023616463651, 0077661336250, 0875208001223, 0045431070147, 0833302008135 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| hazelnuts | 15/61/9/628 | 7.9/40/44/583 | 1 | 4337185342899 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| raisins | 3/0.5/72/300 | 3.3/0/79.1/321 | 5 | 0041415110144, 0041270892605, 0788709633216, 0811455011899, 0400000289656 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cumin | 18/22/34/375 | 0/46.7/0/400 | 2 | 0071692000142, 05229411 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| wheat_flour | 10/1.2/74/345 | 3.6/17.5/49.1/368 | 3 | 0073402345000, 0073402350004, 0073402352008 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| garam_masala | 12/15/45/365 | 9.3/9/40.5/341 | 4 | 8904246930515, 5941337328977, 0016291441248, 5013531000611 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cod_liver | 4/65/1/600 | 4/57.9/1.8/562 | 5 | 4742835010606, 0710228339591, 0646240477129, 4607033687138, 0651357737783 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| pork_ribs | 16/24/0/280 | 15.2/17.1/0.7/264 | 5 | 0792338817312, 0810020935455, 8590421051580, 0251620816988, 0265562125473 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| whole_duck | 16/28/0/320 | 20/18.5/1/337.5 | 4 | 90075391062237, 0075391051092, 0732153024755, 0856108008352 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| vanilla_sugar | 0/0/98/390 | 1.6/9.4/86.8/409.5 | 4 | 7340011312109, 4770412080216, 0652703005839, 0032251022135 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| bouillon_veg | 8/20/25/310 | 11.4/19.8/18/296 | 1 | 8888086784647 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| prunes | 2.2/0.4/55/240 | 2.5/0/65/250 | 5 | 0041220839711, 0713733973724, 0847938001484, 0802763085924, 0041318610284 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| powdered_sugar | 0/0/100/400 | 1.8/8.1/80.2/416.5 | 2 | 0086106032046, 9400597023092 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| red_lentils | 24/1.5/50/330 | 24.5/2/59.4/343 | 5 | 0052851140459, 9317471189051, 0041224463066, 0099482438425, 9317471100032 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| dates | 2.5/0.4/75/300 | 1.8/0.7/55.8/288.5 | 4 | 8595223704870, 8594052880298, 8594014868227, 0044219009027 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| parsley_root | 2.3/0.6/10/55 | 0/0/0/57 | 1 | 0852128004268 | kept: wrong match (OFF has no macros; ours is consistent and matches reference values) |
| rye_flour | 9/1.7/68/330 | 8.6/1.1/62/322 | 1 | 8594060910543 | kept: wrong match (single hit; ours is consistent and matches reference values) |
| walnuts | 15/65/7/654 | 14.3/64.3/14.3/643 | 5 | 0041250884675, 0010300809050, 0193476005423, 0078742201320, 0041303019023 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| rice_paper | 6/0.5/80/345 | 0/0/82.2/339.5 | 4 | 0818850020464, 9421904909281, 0885881000031, 0818850020457 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| olives | 1/15/1/145 | 0.9/15/6.7/143 | 5 | 0070796600111, 0041278557100, 0710069138308, 4800593103517, 8437006912334 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| gluten_free_flour | 2/1/84/350 | 5.3/2.6/76.7/354.2 | 5 | 0838869020019, 0854719006132, 9337096101931, 0011110831644, 0074333200208 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| cornflakes | 7/1/84/370 | 5.8/2.5/72.3/374 | 4 | 8594038912876, 2011000000100, 8595564520603, 8595564520580 | kept: wrong match (different form or variant, e.g. dried, prepared or processed; ours is consistent and matches reference values) |
| pumpkin_seeds | 30/49/11/575 | 0.7/46.1/3.8/574 | 1 | 8586018950732 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |
| brown_lentils | 24/1.5/50/330 | 7.7/1/20/330 | 5 | 9313268037819, 5051379060213, 0015418010589, 0813568002511, 0859215015114 | kept: wrong match (OFF kcal inconsistent with its macros; ours is consistent and matches reference values) |

## Skipped (composites)

bread_rye_wheat, wholegrain_bread, rye_bread_dark, toast_bread, rohlik, houska, baguette, pita, tortilla_wheat, tortilla_wholegrain, hamburger_buns, croissant, kolac, loupak, vanocka, crispbread, rice_cakes, pizza_dough, bread_dumpling, condensed_milk, fruit_yogurt, butter, ghee, cream_cheese, processed_cheese, tvaroh_dessert, oat_drink, instant_cocoa, muesli, choco_cereal, couscous, spaghetti, penne, fusilli, farfalle, macaroni, wholewheat_spaghetti, tagliatelle, fleky, soup_noodles, lasagne_sheets, egg_noodles, rice_noodles, gnocchi, potato_dumpling_mix, peanut_butter, breadcrumbs, frozen_soup_veg, frozen_fries, fish_fingers, chicken_nuggets, pirohy, puff_pastry, frozen_pizza, ice_cream, salami, chorizo, frankfurters, spekacky, liver_pate, ketchup, mayonnaise, tartar_sauce, pesto, pasta_sauce, hummus, tzatziki, bbq_sauce, strawberry_jam, plum_butter, hazelnut_spread, dark_chocolate, milk_chocolate, white_chocolate, cooking_chocolate, butter_biscuits, ladyfingers, wafers, gingerbread, gummy_bears, pudding_powder, halva, cereal_bar, fruit_pouch, potato_chips, salted_sticks

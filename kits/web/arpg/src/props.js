// The carved things a scene may name in "props": their file, how high they stand (metres) and how much room they take (radius).
const P = (file, high, r, tint = null) => ({ file, high, r, tint });
const STONE = [0.72, 0.68, 0.62], DARK = [1.5, 1.42, 1.35];
export const PROPS = {
  tomb_gothic: P("SM_crypt_01", 4.2, 1.9, STONE), tomb_pillars: P("SM_crypt_03", 4.2, 2.1, STONE), tomb_round: P("SM_crypt_04", 3.2, 1.5, STONE), tomb_small: P("SM_crypt_07", 3.4, 1.1, STONE), tomb_long: P("SM_crypt_09", 3.8, 1.5, STONE),
  grave_celtic: P("SM_gravestone_01", 1.35, 0.45, STONE), grave_house: P("SM_gravestone_02", 1.1, 0.4, STONE), grave_cross: P("SM_gravestone_03", 1.6, 0.45, STONE), grave_flat: P("SM_gravestone_07", 1.35, 0.4, STONE), grave_step: P("SM_gravestone_09", 1.5, 0.45, STONE),
  gate_iron: P("SM_arch_03", 4.4, 0, STONE), fountain: P("SM_fountain_02", 1.7, 1.9, STONE), mourner: P("SM_statue_03", 1.8, 0.9, STONE), angel_bowed: P("SM_statue_04", 2.3, 0.6, STONE), angel_cross: P("SM_statue_02", 4, 0.7, STONE), shrine: P("SM_statue_01", 5.4, 1, STONE),
  archangel: P("SM_Statue_archangel_with_stand_with_wings", 6.6, 1.6, DARK), keeper: P("SM_Statue_man_keeper_with_stand", 3.4, 1.4, DARK), keeper_winged: P("SM_Statue_man_keeper_with_stand_with_wings", 3.6, 1.4, DARK), preacher: P("SM_Statue_preacher_with_stand_with_wings", 4.6, 1.5, DARK), lady: P("SM_Statue_woman_keeper_with_stand_with_wings", 3.2, 0.8, DARK),
  urn: P("anc_sm_urn_01a", 0.9, 0.4), vase: P("anc_sm_urn_02", 1.2, 0.35), jar: P("anc_sm_claypot_01", 0.8, 0.35), gold: P("anc_sm_coin_pile_01g", 0.55, 0), chest: P("anc_sm_ornatechest_01a", 0.9, 0.9), totem: P("anc_sm_statue_01a", 2.6, 0.6),
};

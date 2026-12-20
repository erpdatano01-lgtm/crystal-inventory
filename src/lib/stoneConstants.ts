export interface StoneShapeItem {
  id: string; // key/id e.g. 'Sphere', 'Tower', 'Heart'
  code: string; // SKU prefix e.g. 'SPH', 'TOW', 'HRT'
  label: string; // Display name e.g. 'Sphere (ทรงกลม)'
  desc?: string; // Description e.g. 'หินเจียทรงกลม ลูกแก้ว'
  isDefault?: boolean;
}

export interface StoneTypeItem {
  id: string; // key/id e.g. 'Amethyst', 'Citrine', 'Afghanistan Jade'
  code: string; // SKU code e.g. 'AME', 'CIT', 'AFJ'
  label: string; // Display name e.g. 'Amethyst (อเมทิสต์)'
  group?: string; // Market family/group e.g. 'Jade', 'Quartz', 'Jasper'
  isDefault?: boolean;
}

export const STONE_GROUP_ORDER = [
  'Jade',
  'Quartz',
  'Agate',
  'Jasper',
  'Calcite & Fluorite',
  'Obsidian & Protection',
  'Feldspar & Flash',
  'Blue & Green Minerals',
  'Collector Minerals',
  'Other',
] as const;

export const STONE_GROUP_LABELS: Record<string, string> = {
  Jade: 'Jade (ตระกูลหยก)',
  Quartz: 'Quartz (ตระกูลควอตซ์)',
  Agate: 'Agate & Chalcedony (อาเกต / โมรา)',
  Jasper: 'Jasper (แจสเปอร์)',
  'Calcite & Fluorite': 'Calcite & Fluorite (แคลไซต์ / ฟลูออไรต์)',
  'Obsidian & Protection': 'Obsidian & Tourmaline (ออบซิเดียน / ทัวร์มาลีน)',
  'Feldspar & Flash': 'Moonstone & Labradorite (มูนสโตน / ลาบราดอไรต์)',
  'Blue & Green Minerals': 'Blue & Green Minerals (แร่สีฟ้า-เขียว)',
  'Collector Minerals': 'Collector & Special Minerals (แร่สะสมและอื่นๆ)',
  Other: 'Other (แร่/หินชนิดอื่นๆ)',
};

export const DEFAULT_STONE_SHAPES: StoneShapeItem[] = [
  { id: 'Cabochon', code: 'CAB', label: 'Cabochon (หลังเบี้ย / All Shape)', desc: 'หินเจียหลังเบี้ยทุกทรง และเศษเจีย', isDefault: true },
  { id: 'Carved', code: 'CRV', label: 'Carved (หินแกะสลัก)', desc: 'งานแกะสลักรูปทรงต่างๆ', isDefault: true },
  { id: 'Faceted', code: 'FAC', label: 'Faceted (เจียเหลี่ยมเพชรพลอย)', desc: 'หินเจียแบบหน้าตัด เครื่องประดับ เพชรพลอย', isDefault: true },
  { id: 'Palm', code: 'PLM', label: 'Palm / Polished (เจียทรงมน/รี/หัวใจ)', desc: 'หินเจียทรงกลมแบน รี หัวใจ มนๆ ทุกแบบ', isDefault: true },
  { id: 'Raw', code: 'RAW', label: 'Raw / Specimen (หินดิบ)', desc: 'หินดิบ ผลึกธรรมชาติ ก้อนแร่สะสม', isDefault: true },
  { id: 'Sphere', code: 'SPH', label: 'Sphere (ทรงกลม)', desc: 'หินเจียทรงกลม ลูกแก้ว', isDefault: true },
  { id: 'Tower', code: 'TOW', label: 'Tower (แท่ง/เสา)', desc: 'หินทรงแท่งปลายแหลม ตั้งโต๊ะ', isDefault: true },
  { id: 'Tumbled', code: 'TUM', label: 'Tumbled (หินก้อนขัดเงา)', desc: 'หินก้อนกลิ้งขัดมัน พกพา', isDefault: true },
];

export const DEFAULT_STONE_TYPES: StoneTypeItem[] = [
  // === Jade (ตระกูลหยก) ===
  { id: 'Jade', code: 'JAD', label: 'Jade (หยก)', group: 'Jade', isDefault: true },
  { id: 'Afghanistan Jade', code: 'AFJ', label: 'Afghanistan Jade (หยกอัฟกานิสถาน)', group: 'Jade', isDefault: true },
  { id: 'Black Jade', code: 'BLJ', label: 'Black Jade (หยกดำ)', group: 'Jade', isDefault: true },
  { id: 'Burmese Jadeite', code: 'BUJ', label: 'Burmese Jadeite (หยกพม่า / เจไดต์)', group: 'Jade', isDefault: true },
  { id: 'Green Jade', code: 'GRJ', label: 'Green Jade (หยกเขียว)', group: 'Jade', isDefault: true },
  { id: 'Lavender Jade', code: 'LAJ', label: 'Lavender Jade (หยกม่วง / ลาเวนเดอร์)', group: 'Jade', isDefault: true },
  { id: 'Nephrite Jade', code: 'NEJ', label: 'Nephrite Jade (หยกเนฟไฟรต์)', group: 'Jade', isDefault: true },
  { id: 'White Jade', code: 'WHJ', label: 'White Jade (หยกขาว)', group: 'Jade', isDefault: true },
  { id: 'Yellow Jade', code: 'YEJ', label: 'Yellow Jade (หยกเหลือง)', group: 'Jade', isDefault: true },

  // === Quartz (ตระกูลควอตซ์) ===
  { id: 'Amethyst', code: 'AME', label: 'Amethyst (อเมทิสต์)', group: 'Quartz', isDefault: true },
  { id: 'Ametrine', code: 'AMT', label: 'Ametrine (อเมทริน)', group: 'Quartz', isDefault: true },
  { id: 'Blue Aventurine', code: 'BAV', label: 'Blue Aventurine (บลูอเวนจูรีน)', group: 'Quartz', isDefault: true },
  { id: 'Citrine', code: 'CIT', label: 'Citrine (ซิทริน)', group: 'Quartz', isDefault: true },
  { id: 'Clear Quartz', code: 'QUA', label: 'Clear Quartz (เขี้ยวหนุมาน/ควอตซ์ใส)', group: 'Quartz', isDefault: true },
  { id: 'Green Aventurine', code: 'GRA', label: 'Green Aventurine (กรีนอเวนจูรีน)', group: 'Quartz', isDefault: true },
  { id: 'Rose Quartz', code: 'ROQ', label: 'Rose Quartz (โรสควอตซ์)', group: 'Quartz', isDefault: true },
  { id: 'Rutilated Quartz', code: 'RUT', label: 'Rutilated Quartz (ไหมทอง/ไหม 5 สี)', group: 'Quartz', isDefault: true },
  { id: 'Smoky Quartz', code: 'SMQ', label: 'Smoky Quartz (สโมกกี้ควอตซ์)', group: 'Quartz', isDefault: true },
  { id: 'Strawberry Quartz', code: 'STQ', label: 'Strawberry Quartz (สตรอว์เบอร์รีควอตซ์)', group: 'Quartz', isDefault: true },
  { id: "Tiger's Eye", code: 'TIG', label: "Tiger's Eye (คดไม้สัก / ไทเกอร์อาย)", group: 'Quartz', isDefault: true },

  // === Agate & Chalcedony (อาเกต / โมรา) ===
  { id: 'Blue Lace Agate', code: 'BLA', label: 'Blue Lace Agate (บลูเลซอาเกต)', group: 'Agate', isDefault: true },
  { id: 'Botswana Agate', code: 'BOA', label: 'Botswana Agate (บอตสวานาอาเกต)', group: 'Agate', isDefault: true },
  { id: 'Carnelian', code: 'CAR', label: 'Carnelian (คาร์เนเลียน)', group: 'Agate', isDefault: true },
  { id: 'Crazy Lace Agate', code: 'CLA', label: 'Crazy Lace Agate (เครซี่เลซอาเกต)', group: 'Agate', isDefault: true },
  { id: 'Flower Agate', code: 'FLA', label: 'Flower Agate (ฟลาวเวอร์อาเกต / โมราลายดอกไม้)', group: 'Agate', isDefault: true },
  { id: 'Moss Agate', code: 'MOA', label: 'Moss Agate (มอสอาเกต)', group: 'Agate', isDefault: true },
  { id: 'Onyx', code: 'ONY', label: 'Onyx (โอนิกซ์ / นิล)', group: 'Agate', isDefault: true },
  { id: 'Tree Agate', code: 'TRA', label: 'Tree Agate (ทรีอาเกต)', group: 'Agate', isDefault: true },

  // === Jasper (แจสเปอร์) ===
  { id: 'Bumblebee Jasper', code: 'BBJ', label: 'Bumblebee Jasper (บัมเบิลบีแจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Dalmatian Jasper', code: 'DAJ', label: 'Dalmatian Jasper (ดัลเมเชียนแจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Dragon Blood Jasper', code: 'DBJ', label: 'Dragon Blood Jasper (แจสเปอร์เลือดมังกร)', group: 'Jasper', isDefault: true },
  { id: 'Green Zebra Jasper', code: 'GZJ', label: 'Green Zebra Jasper (แจสเปอร์ลายม้าลายเขียว)', group: 'Jasper', isDefault: true },
  { id: 'Jasper', code: 'JAS', label: 'Jasper (แจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Mookaite Jasper', code: 'MKJ', label: 'Mookaite Jasper (มูไคต์แจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Ocean Jasper', code: 'OCJ', label: 'Ocean Jasper (โอเชียนแจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Picture Jasper', code: 'PIJ', label: 'Picture Jasper (พิคเจอร์แจสเปอร์)', group: 'Jasper', isDefault: true },
  { id: 'Red Jasper', code: 'REJ', label: 'Red Jasper (เรดแจสเปอร์)', group: 'Jasper', isDefault: true },

  // === Calcite & Fluorite (แคลไซต์ / ฟลูออไรต์) ===
  { id: 'Calcite', code: 'CAL', label: 'Calcite (แคลไซต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Caribbean Calcite', code: 'CAC', label: 'Caribbean Calcite (แคริบเบียนแคลไซต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Fluorite', code: 'FLU', label: 'Fluorite (ฟลูออไรต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Green Calcite', code: 'GCA', label: 'Green Calcite (กรีนแคลไซต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Honey Calcite', code: 'HCA', label: 'Honey Calcite (ฮันนีแคลไซต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Mangano Calcite', code: 'MCA', label: 'Mangano Calcite (แมงกาโนแคลไซต์)', group: 'Calcite & Fluorite', isDefault: true },
  { id: 'Rainbow Fluorite', code: 'RFL', label: 'Rainbow Fluorite (เรนโบว์ฟลูออไรต์)', group: 'Calcite & Fluorite', isDefault: true },

  // === Obsidian & Protection (ออบซิเดียน / ทัวร์มาลีน) ===
  { id: 'Black Obsidian', code: 'BOB', label: 'Black Obsidian (ออบซิเดียนดำ)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Black Tourmaline', code: 'TOU', label: 'Black Tourmaline (ทัวร์มาลีนดำ)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Gold Sheen Obsidian', code: 'GSO', label: 'Gold Sheen Obsidian (ออบซิเดียนประกายทอง)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Green Tourmaline', code: 'GRT', label: 'Green Tourmaline (ทัวร์มาลีนเขียว)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Hematite', code: 'HEM', label: 'Hematite (เฮมาไทต์ / แร่เหล็กไหล)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Mahogany Obsidian', code: 'MHO', label: 'Mahogany Obsidian (มะฮอกกานีออบซิเดียน)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Pink Tourmaline', code: 'PKT', label: 'Pink Tourmaline (ทัวร์มาลีนชมพู)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Shungite', code: 'SHU', label: 'Shungite (ชุงไกต์)', group: 'Obsidian & Protection', isDefault: true },
  { id: 'Snowflake Obsidian', code: 'SNO', label: 'Snowflake Obsidian (สโนว์เฟล็กออบซิเดียน)', group: 'Obsidian & Protection', isDefault: true },

  // === Feldspar & Flash (มูนสโตน / ลาบราดอไรต์) ===
  { id: 'Amazonite', code: 'AMA', label: 'Amazonite (แอมะซอไนต์)', group: 'Feldspar & Flash', isDefault: true },
  { id: 'Labradorite', code: 'LAB', label: 'Labradorite (ลาบราดอไรต์)', group: 'Feldspar & Flash', isDefault: true },
  { id: 'Moonstone', code: 'MOO', label: 'Moonstone (มูนสโตน)', group: 'Feldspar & Flash', isDefault: true },
  { id: 'Rainbow Moonstone', code: 'RMO', label: 'Rainbow Moonstone (เรนโบว์มูนสโตน)', group: 'Feldspar & Flash', isDefault: true },
  { id: 'Sunstone', code: 'SUN', label: 'Sunstone (ซันสโตน)', group: 'Feldspar & Flash', isDefault: true },

  // === Blue & Green Minerals (แร่สีฟ้า-เขียว) ===
  { id: 'Apatite', code: 'APA', label: 'Apatite (อะพาไทต์)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Aquamarine', code: 'AQU', label: 'Aquamarine (อความารีน)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Azurite', code: 'AZU', label: 'Azurite (อะซูไรต์)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Chrysocolla', code: 'CHR', label: 'Chrysocolla (ไครโซคอลลา)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Lapis Lazuli', code: 'LAP', label: 'Lapis Lazuli (ลาพิส ลาซูลี)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Larimar', code: 'LAR', label: 'Larimar (ลาริมาร์)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Malachite', code: 'MAL', label: 'Malachite (มาลาไคต์)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Sodalite', code: 'SOD', label: 'Sodalite (โซดาไลต์)', group: 'Blue & Green Minerals', isDefault: true },
  { id: 'Turquoise', code: 'TUR', label: 'Turquoise (เทอร์ควอยซ์)', group: 'Blue & Green Minerals', isDefault: true },

  // === Collector & Special Minerals (แร่สะสมและอื่นๆ) ===
  { id: 'Bloodstone', code: 'BLO', label: 'Bloodstone (บลัดสโตน)', group: 'Collector Minerals', isDefault: true },
  { id: 'Celestite', code: 'CEL', label: 'Celestite (เซเลสไทต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Charoite', code: 'CHA', label: 'Charoite (ชาโรไอต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Chinese Writing Stone', code: 'CWS', label: 'Chinese Writing Stone (หินอักษรจีน / หินตัวหนังสือจีน)', group: 'Collector Minerals', isDefault: true },
  { id: 'Garnet', code: 'GAR', label: 'Garnet (โกเมน / การ์เน็ต)', group: 'Collector Minerals', isDefault: true },
  { id: 'Howlite', code: 'HOW', label: 'Howlite (ฮาวไลต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Kyanite', code: 'KYA', label: 'Kyanite (ไคยาไนต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Lepidolite', code: 'LEP', label: 'Lepidolite (เลพิโดไลต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Moldavite', code: 'MOL', label: 'Moldavite (โมลดาไวต์/สะเก็ดดาวเขียว)', group: 'Collector Minerals', isDefault: true },
  { id: 'Morganite', code: 'MOR', label: 'Morganite (มอร์แกไนต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Peridot', code: 'PER', label: 'Peridot (เพอริดอต)', group: 'Collector Minerals', isDefault: true },
  { id: 'Pyrite', code: 'PYR', label: 'Pyrite (ไพไรต์/แร่ดูดทรัพย์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Rhodochrosite', code: 'RHC', label: 'Rhodochrosite (โรโดโครไซต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Rhodonite', code: 'RHN', label: 'Rhodonite (โรโดไนต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Selenite', code: 'SEL', label: 'Selenite (เซเลไนต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Serpentine', code: 'SRP', label: 'Serpentine (เซอร์เพนทีน)', group: 'Collector Minerals', isDefault: true },
  { id: 'Unakite', code: 'UNA', label: 'Unakite (ยูนาไคต์)', group: 'Collector Minerals', isDefault: true },
  { id: 'Zoisite', code: 'ZOI', label: 'Zoisite (ซอยไซต์ / รูบี้ซอยไซต์)', group: 'Collector Minerals', isDefault: true },

  // === Other ===
  { id: 'Other', code: 'CRY', label: 'แร่/หินชนิดอื่นๆ (Other Mineral)', group: 'Other', isDefault: true },
];

const DEFAULT_GROUP_BY_ID = new Map(
  DEFAULT_STONE_TYPES.map((s) => [s.id.toLowerCase(), s.group || 'Collector Minerals'])
);

/**
 * Infer a stone's market group from its explicit `group` or name/label
 */
export function inferStoneGroup(
  stone: Pick<StoneTypeItem, 'id' | 'label' | 'group'>
): string {
  if (stone.group && STONE_GROUP_LABELS[stone.group]) {
    return stone.group;
  }
  const byId = DEFAULT_GROUP_BY_ID.get(stone.id.toLowerCase());
  if (byId) return byId;

  const text = `${stone.id} ${stone.label}`.toLowerCase();
  if (text.includes('jade') || text.includes('หยก')) return 'Jade';
  if (text.includes('jasper') || text.includes('แจสเปอร์')) return 'Jasper';
  if (
    text.includes('agate') ||
    text.includes('carnelian') ||
    text.includes('onyx') ||
    text.includes('อาเกต') ||
    text.includes('โมรา')
  ) {
    return 'Agate';
  }
  if (
    text.includes('quartz') ||
    text.includes('amethyst') ||
    text.includes('citrine') ||
    text.includes('ametrine') ||
    text.includes('aventurine') ||
    text.includes('tiger') ||
    text.includes('ควอตซ์') ||
    text.includes('ไหมทอง')
  ) {
    return 'Quartz';
  }
  if (text.includes('calcite') || text.includes('fluorite')) {
    return 'Calcite & Fluorite';
  }
  if (
    text.includes('obsidian') ||
    text.includes('tourmaline') ||
    text.includes('shungite') ||
    text.includes('hematite')
  ) {
    return 'Obsidian & Protection';
  }
  if (
    text.includes('moonstone') ||
    text.includes('labradorite') ||
    text.includes('sunstone') ||
    text.includes('amazonite')
  ) {
    return 'Feldspar & Flash';
  }
  if (
    text.includes('aquamarine') ||
    text.includes('azurite') ||
    text.includes('lapis') ||
    text.includes('larimar') ||
    text.includes('malachite') ||
    text.includes('sodalite') ||
    text.includes('turquoise') ||
    text.includes('chrysocolla') ||
    text.includes('apatite')
  ) {
    return 'Blue & Green Minerals';
  }
  if (stone.id.toLowerCase() === 'other') return 'Other';
  return 'Collector Minerals';
}

/**
 * Merge newly added market/default stones and group metadata into a shop's saved stone list
 * without overwriting custom stones or user-edited labels/codes.
 */
export function mergeDefaultStoneTypes(savedStones: StoneTypeItem[]): StoneTypeItem[] {
  const byId = new Map<string, StoneTypeItem>();
  const usedCodes = new Set<string>();

  for (const s of savedStones) {
    const key = s.id.toLowerCase().trim();
    if (!key) continue;
    const enriched: StoneTypeItem = {
      ...s,
      group: inferStoneGroup(s),
    };
    byId.set(key, enriched);
    if (s.code) usedCodes.add(s.code.toUpperCase());
  }

  for (const def of DEFAULT_STONE_TYPES) {
    const key = def.id.toLowerCase();
    if (!byId.has(key)) {
      let code = def.code.toUpperCase();
      if (usedCodes.has(code)) {
        // Pick a guaranteed non-colliding 3-char code so existing shop SKUs are never shadowed
        const letters = def.id.toUpperCase().replace(/[^A-Z]/g, '');
        const prefix = (letters.slice(0, 2) || 'CR').padEnd(2, 'X');
        let resolved: string | null = null;
        for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
          const candidate = `${prefix}${ch}`;
          if (!usedCodes.has(candidate)) {
            resolved = candidate;
            break;
          }
        }
        code = resolved || `${def.code.slice(0, 2)}9`;
      }
      usedCodes.add(code);
      byId.set(key, { ...def, code });
    }
  }

  return sortAlphabetically(Array.from(byId.values()));
}

/**
 * Group stones by market family in `STONE_GROUP_ORDER`, keeping items sorted A-Z inside each group.
 */
export function groupStoneTypes(
  stones: StoneTypeItem[]
): Array<{ group: string; label: string; items: StoneTypeItem[] }> {
  const buckets = new Map<string, StoneTypeItem[]>();

  for (const s of stones) {
    const grp = inferStoneGroup(s);
    const list = buckets.get(grp) || [];
    list.push({ ...s, group: grp });
    buckets.set(grp, list);
  }

  const orderedGroups: Array<{ group: string; label: string; items: StoneTypeItem[] }> = [];

  for (const grp of STONE_GROUP_ORDER) {
    const items = buckets.get(grp);
    if (items && items.length > 0) {
      orderedGroups.push({
        group: grp,
        label: STONE_GROUP_LABELS[grp] || grp,
        items: sortAlphabetically(items),
      });
      buckets.delete(grp);
    }
  }

  // Any extra custom groups
  for (const [grp, items] of Array.from(buckets.entries())) {
    if (items.length > 0) {
      orderedGroups.push({
        group: grp,
        label: STONE_GROUP_LABELS[grp] || grp,
        items: sortAlphabetically(items),
      });
    }
  }

  return orderedGroups;
}

/**
 * Sort items alphabetically A-Z by English name / id
 * Keeps 'Other' at the end of the list
 */
export function sortAlphabetically<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.id.toLowerCase() === 'other') return 1;
    if (b.id.toLowerCase() === 'other') return -1;
    return a.id.localeCompare(b.id, 'en', { sensitivity: 'base' });
  });
}

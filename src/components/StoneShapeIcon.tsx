import React from 'react';

interface StoneShapeIconProps {
  shape?: string | null;
  className?: string;
}

/**
 * Cute, minimal rounded-stroke SVG icons for crystal/stone shapes.
 */
export default function StoneShapeIcon({ shape, className = 'w-4 h-4' }: StoneShapeIconProps) {
  const s = (shape || '').toLowerCase();

  // Sphere / Ball
  if (s.includes('sphere') || s.includes('ball') || s.includes('กลม') || s.includes('ลูกแก้ว')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" className="fill-purple-100 stroke-purple-600" strokeWidth="1.75" />
        <path
          d="M9 8.5c1-.9 2.3-1.3 3.5-1.1"
          className="stroke-white"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <circle cx="15.5" cy="9.2" r="0.8" className="fill-white" />
      </svg>
    );
  }

  // Tower / Obelisk / Point
  if (
    s.includes('tower') ||
    s.includes('point') ||
    s.includes('obelisk') ||
    s.includes('แท่ง') ||
    s.includes('เสา')
  ) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M12 3L16.5 8.2L15.5 20.5H8.5L7.5 8.2L12 3Z"
          className="fill-indigo-100 stroke-indigo-600"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M12 3V20.5M7.8 8.5H16.2"
          className="stroke-indigo-400"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Cabochon / Teardrop (ทรงหยดน้ำ)
  if (s.includes('cabochon') || s.includes('cab') || s.includes('หยดน้ำ') || s.includes('คาโบ')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M12 3.5C12 3.5 18 10.2 18 14.2C18 17.6 15.3 20.5 12 20.5C8.7 20.5 6 17.6 6 14.2C6 10.2 12 3.5 12 3.5Z"
          className="fill-sky-100 stroke-sky-600"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 13.5C9.5 11.8 10.6 9.8 11.4 8.6"
          className="stroke-white"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Tumbled (ทรงหินก้อนมน)
  if (s.includes('tumble') || s.includes('pebble') || s.includes('กลิ้ง') || s.includes('หินก้อน')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M6.2 10.2C7.4 6.8 10.8 5.5 14.5 6.4C17.8 7.2 19.8 10.2 19.2 13.8C18.6 17.2 15.2 18.8 11.2 18.5C7.2 18.2 4.8 14.2 6.2 10.2Z"
          className="fill-violet-100 stroke-violet-600"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M9.2 9.5C10.3 8.5 11.8 8.2 13.2 8.4"
          className="stroke-white"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Sliced / Slab (สี่เหลี่ยมผืนผ้า)
  if (s.includes('slice') || s.includes('slab') || s.includes('แผ่น') || s.includes('สี่เหลี่ยม')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="4"
          y="6.5"
          width="16"
          height="11"
          rx="2.2"
          className="fill-emerald-100 stroke-emerald-600"
          strokeWidth="1.75"
        />
        <path
          d="M8.5 9.5L11.5 14.5M12.5 9.5L14.5 12.8"
          className="stroke-white"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Palm / Heart / Worry stone
  if (
    s.includes('palm') ||
    s.includes('heart') ||
    s.includes('polished') ||
    s.includes('มน') ||
    s.includes('หัวใจ')
  ) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect
          x="5.5"
          y="4.5"
          width="13"
          height="15"
          rx="6.5"
          className="fill-rose-100 stroke-rose-500"
          strokeWidth="1.75"
        />
        <path
          d="M9.5 8.5c.8-.7 1.7-1 2.5-.9"
          className="stroke-white"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Raw / Specimen / Cluster / Geode
  if (
    s.includes('raw') ||
    s.includes('cluster') ||
    s.includes('specimen') ||
    s.includes('geode') ||
    s.includes('ดิบ') ||
    s.includes('ผลึก')
  ) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M7 19L5 12L9.5 6L13 8.5L16.5 5L19.5 11.5L17.5 19H7Z"
          className="fill-amber-100 stroke-amber-600"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M9.5 6L11 13L7 19M13 8.5L14 14L17.5 19"
          className="stroke-amber-400"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  // Carving / Animal / Figurine
  if (s.includes('carv') || s.includes('แกะ')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <path
          d="M12 3.5L14.5 9L20 9.8L16 13.8L17 19.5L12 16.8L7 19.5L8 13.8L4 9.8L9.5 9L12 3.5Z"
          className="fill-teal-100 stroke-teal-600"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Bracelet / Bead / Ring
  if (s.includes('brace') || s.includes('bead') || s.includes('กำไล') || s.includes('ข้อมือ')) {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="7" className="stroke-pink-500" strokeWidth="2.2" strokeDasharray="3 2.5" />
        <circle cx="12" cy="5" r="2" className="fill-pink-200 stroke-pink-600" strokeWidth="1.4" />
      </svg>
    );
  }

  // Default / All Shapes: Cute faceted gem crystal
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7.5 4.5H16.5L20.5 9.5L12 20L3.5 9.5L7.5 4.5Z"
        className="fill-purple-100 stroke-purple-600"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 9.5H20.5M9 4.5L7.5 9.5L12 20L16.5 9.5L15 4.5"
        className="stroke-purple-400"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

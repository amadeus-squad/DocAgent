import type { Language } from '../../shared/types';

export type DesignId = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10';

export interface Design {
  id: DesignId;
  name: Record<Language, string>;
  tagline: Record<Language, string>;
  /** Three preview swatches: background, accent, highlight. */
  swatches: [string, string, string];
}

export const designs: Design[] = [
  {
    id: '1',
    name: { fr: 'Héritage', en: 'Heritage', ar: 'إرث' },
    tagline: { fr: 'Crème, vert profond et or classique.', en: 'Cream, deep green and classic gold.', ar: 'كريمي وأخضر داكن وذهبي كلاسيكي.' },
    swatches: ['#f3eee4', '#1f5c49', '#c79a43'],
  },
  {
    id: '2',
    name: { fr: 'Minuit', en: 'Midnight', ar: 'منتصف الليل' },
    tagline: { fr: 'Mode sombre Quicky : nuit profonde, bleu et cyan.', en: 'Quicky dark mode: deep night, blue and cyan.', ar: 'الوضع الداكن لكويكي: ليل عميق وأزرق وسماوي.' },
    swatches: ['#0a0e17', '#4d94ff', '#00e0ff'],
  },
  {
    id: '3',
    name: { fr: 'Sable', en: 'Sand', ar: 'رمال' },
    tagline: { fr: 'Tons chauds et terre cuite.', en: 'Warm tones and terracotta.', ar: 'درجات دافئة وطين محروق.' },
    swatches: ['#f6efe3', '#b4552d', '#d9a441'],
  },
  {
    id: '4',
    name: { fr: 'Bureau', en: 'Office', ar: 'مكتب' },
    tagline: { fr: 'Ardoise sobre et bleu professionnel.', en: 'Sober slate and professional blue.', ar: 'رمادي هادئ وأزرق مهني.' },
    swatches: ['#eef1f5', '#2f5d9f', '#7aa2d6'],
  },
  {
    id: '5',
    name: { fr: 'Quicky', en: 'Quicky', ar: 'كويكي' },
    tagline: { fr: 'Bleu électrique et blanc net, inspiré de Quicky Prime.', en: 'Electric blue on crisp white, inspired by Quicky Prime.', ar: 'أزرق كهربائي وأبيض ناصع، مستوحى من Quicky Prime.' },
    swatches: ['#f8fafc', '#0066ff', '#00e0ff'],
  },
  {
    id: '6',
    name: { fr: 'Bordeaux', en: 'Bordeaux', ar: 'بوردو' },
    tagline: { fr: 'Rouge vin, rose poudré et or rosé.', en: 'Wine red, powdered rose and rose gold.', ar: 'أحمر نبيذي ووردي ناعم وذهبي وردي.' },
    swatches: ['#f7eeec', '#7d2436', '#c08a6a'],
  },
  {
    id: '7',
    name: { fr: 'Océan', en: 'Ocean', ar: 'محيط' },
    tagline: { fr: 'Bleu-vert profond et écume claire.', en: 'Deep teal and pale foam.', ar: 'أزرق مخضر عميق وزبد فاتح.' },
    swatches: ['#eaf4f3', '#0f6b6b', '#3fa7a0'],
  },
  {
    id: '8',
    name: { fr: 'Papier', en: 'Paper', ar: 'ورق' },
    tagline: { fr: 'Noir et blanc éditorial, sans distraction.', en: 'Editorial black and white, distraction-free.', ar: 'أبيض وأسود تحريري بلا تشتيت.' },
    swatches: ['#f4f2ed', '#1c1c1a', '#8a8578'],
  },
  {
    id: '9',
    name: { fr: 'Néon', en: 'Neon', ar: 'نيون' },
    tagline: { fr: 'Nuit sombre, magenta et cyan électriques.', en: 'Dark night, electric magenta and cyan.', ar: 'ليل داكن وأرجواني وسماوي كهربائي.' },
    swatches: ['#0b0b18', '#ff3d8b', '#39e6d0'],
  },
  {
    id: '10',
    name: { fr: 'Pastel', en: 'Pastel', ar: 'باستيل' },
    tagline: { fr: 'Lavande, brume et douceur rosée.', en: 'Lavender, mist and soft rose.', ar: 'خزامى وضباب ووردي ناعم.' },
    swatches: ['#f4f0fb', '#6d5bb8', '#d98cb3'],
  },
];

export const defaultDesign: DesignId = '5';

export function designById(id: string | null | undefined): Design | undefined {
  return designs.find(design => design.id === id);
}

export function designFromCommand(text: string): Design | undefined {
  const match = text.trim().match(/^\/(\d{1,2})$/);
  if (!match) return undefined;
  return designById(match[1]);
}

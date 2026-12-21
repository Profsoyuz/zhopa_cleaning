import type { Грязь } from './dirtShader';

export type ModelFormat = 'obj' | 'fbx' | 'gltf';
export const ПОРОГ_ЗАВЕРШЕНИЯ = 90;
export type ModelConfig = { id: string; title: string; subtitle: string; format: ModelFormat; url: string; scale: number; defaultDirt?: Грязь; texture?: string; cleanTexture?: string; materialFile?: string };

const publicFile = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

// Новую вещь можно подключить конфигом: загрузчик сам центрирует и нормализует размеры.
export const models: ModelConfig[] = [
  { id: 'camera', title: 'Старая камера', subtitle: 'Нашлась у самой кромки болота', format: 'obj', url: publicFile('/models/camera/camera_only.obj'), scale: 1.15, materialFile: 'camera_only.mtl', cleanTexture: publicFile('/models/camera/camera_Base_color_clean.jpg') },
  { id: 'cattroller', title: 'cattroller', subtitle: 'Терпеливо ждал хозяина в пыльной коробке', defaultDirt: 'пыль', format: 'obj', url: publicFile('/models/cattroller/controller_3.obj'), scale: 1.2 },
  { id: 'delivery-box', title: 'Коробка из комнаты с коробками', subtitle: 'Доставка из очень далёкого места', format: 'fbx', url: publicFile('/models/delivery-box/box.fbx'), scale: 1.1, texture: publicFile('/models/delivery-box/textures/Cozybox_Bear_01.png') },
  { id: 'eevee', title: 'Покемон', subtitle: 'Найден в зарослях и ждёт заботы', format: 'fbx', url: publicFile('/models/eevee/eevee.fbx'), scale: 1.05 }
];

export type Палитра = 'тростник' | 'мята' | 'сумерки';
export const палитры: Record<Палитра, {фон: string; акцент: string}> = {
  тростник: { фон: '#dce2d5', акцент: '#647b62' },
  мята: { фон: '#dce9e2', акцент: '#568778' },
  сумерки: { фон: '#e2dce5', акцент: '#796982' }
};

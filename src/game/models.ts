import type { Грязь } from './dirtShader';

export type ModelFormat = 'obj' | 'fbx' | 'gltf';
export { ПОРОГ_ЗАВЕРШЕНИЯ } from './cleaningProgress';
export type ModelConfig = { id: string; title: string; subtitle: string; format: ModelFormat; url: string; scale: number; saveVersion: number; completionThreshold?: number; finishAtDisplayPercent?: number; displayRawProgress?: boolean; defaultDirt?: Грязь; texture?: string; cleanTexture?: string; materialFile?: string };

const publicFile = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;

// Увеличивайте saveVersion при изменении геометрии, UV или порядка мешей: старые маски несовместимы.
// Новую вещь можно подключить конфигом: загрузчик сам центрирует и нормализует размеры.
export const models: ModelConfig[] = [
  { id: 'camera', saveVersion: 1, completionThreshold: 85, displayRawProgress: true, title: 'Старая камера', subtitle: 'Нашлась у самой кромки болота', format: 'obj', url: publicFile('/models/camera/camera_only.obj'), scale: 1.15, materialFile: 'camera_only.mtl', cleanTexture: publicFile('/models/camera/camera_Base_color_clean.jpg') },
  { id: 'cattroller', saveVersion: 1, completionThreshold: 66, finishAtDisplayPercent: 64, title: 'cattroller', subtitle: 'Терпеливо ждал хозяина в пыльной коробке', defaultDirt: 'пыль', format: 'obj', url: publicFile('/models/cattroller/controller_3.obj'), scale: 1.2 },
  { id: 'delivery-box', saveVersion: 1, title: 'Коробка из комнаты с коробками', subtitle: 'Доставка из очень далёкого места', format: 'fbx', url: publicFile('/models/delivery-box/box.fbx'), scale: 1.1, texture: publicFile('/models/delivery-box/textures/Cozybox_Bear_01.png') },
  { id: 'eevee', saveVersion: 1, title: 'Покемон', subtitle: 'Найден в зарослях и ждёт заботы', format: 'fbx', url: publicFile('/models/eevee/eevee.fbx'), scale: 1.05 }
];

export type Палитра = 'тростник' | 'мята' | 'сумерки';
export const палитры: Record<Палитра, {фон: string; акцент: string}> = {
  тростник: { фон: '#dce2d5', акцент: '#647b62' },
  мята: { фон: '#dce9e2', акцент: '#568778' },
  сумерки: { фон: '#e2dce5', акцент: '#796982' }
};

import Konva from 'konva';
import { exportSizing } from './exportSizing';

export function exportBoardPNG(content: Konva.Group, title: string, dark = false) {
  if (!content.getChildren().length) throw new Error('На доске пока нет объектов');
  for (const node of content.find('Image')) {
    const image = (node as Konva.Image).image() as HTMLImageElement | undefined;
    if (!image || !image.complete || !image.naturalWidth) throw new Error('Дождитесь загрузки всех изображений');
  }
  const clone = content.clone({ x: 0, y: 0, scaleX: 1, scaleY: 1, listening: false });
  for (const node of clone.find(() => true)) node.setAttrs({ shadowEnabled: false, draggable: false, listening: false });
  const bounds = clone.getClientRect({ skipShadow: true });
  const size = exportSizing(bounds);
  const container = document.createElement('div');
  const stage = new Konva.Stage({ container, width: size.pixelWidth, height: size.pixelHeight });
  try {
    const layer = new Konva.Layer({ listening: false });
    stage.add(layer);
    layer.add(new Konva.Rect({ width: size.pixelWidth, height: size.pixelHeight, fill: dark ? '#333' : '#fff' }));
    clone.setAttrs({ x: -size.x * size.scale, y: -size.y * size.scale, scaleX: size.scale, scaleY: size.scale });
    layer.add(clone);
    layer.draw();
    const link = document.createElement('a');
    link.download = `${title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100) || 'not-miro'}.png`;
    link.href = stage.toDataURL({ pixelRatio: 1 });
    document.body.append(link);
    link.click();
    link.remove();
  } finally { stage.destroy(); clone.destroy(); container.remove(); }
}

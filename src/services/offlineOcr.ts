import { Capacitor, registerPlugin } from '@capacitor/core';

export interface OcrTextBox {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  confidence: number;
}

export interface OfflineOcrOutput {
  imageWidth: number;
  imageHeight: number;
  engine: string;
  boxes: OcrTextBox[];
}

interface OfflineOcrNativePlugin {
  recognize(options: { base64: string }): Promise<OfflineOcrOutput>;
}

const OfflineOcrNative = registerPlugin<OfflineOcrNativePlugin>('OfflineOcr');

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取截图文件失败'));
    reader.readAsDataURL(file);
  });
}

/**
 * Run 100% offline on-device Chinese OCR via Capacitor native plugin
 * (ML Kit Chinese Text Recognition Bundled model — zero Play Services download, zero API cost).
 * Strictly NO silent mock fallback: throws explicit error if running on Web or if recognition fails.
 */
export async function runOfflineChineseOcr(file: File): Promise<OfflineOcrOutput> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error(
      '离线端侧中文 OCR（ML Kit Bundled 模型）仅在 Android 真机 APK 中可用；当前 Web 预览可使用下方「粘贴 JSON 导入」或配置视觉 LLM 接口。'
    );
  }

  const base64 = await fileToDataUrl(file);
  if (!base64) {
    throw new Error('截图数据为空，请重新选择图片');
  }

  const res = await OfflineOcrNative.recognize({ base64 });
  if (!res || !Array.isArray(res.boxes) || res.boxes.length === 0) {
    throw new Error('离线 OCR 未在截图中检测到任何文字框，请确认图片清晰且包含基金持仓列表');
  }

  return {
    imageWidth: Number(res.imageWidth) > 0 ? Number(res.imageWidth) : 1080,
    imageHeight: Number(res.imageHeight) > 0 ? Number(res.imageHeight) : 2400,
    engine: String(res.engine || 'mlkit-chinese-bundled'),
    boxes: res.boxes.map((b) => ({
      text: String(b.text || '').trim(),
      left: Number(b.left) || 0,
      top: Number(b.top) || 0,
      right: Number(b.right) || 0,
      bottom: Number(b.bottom) || 0,
      confidence: Number.isFinite(Number(b.confidence)) ? Number(b.confidence) : 0.8,
    })),
  };
}

package com.nasdaqbao.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;

@CapacitorPlugin(name = "OfflineOcr")
public class OfflineOcrPlugin extends Plugin {

    @PluginMethod
    public void recognize(PluginCall call) {
        String rawBase64 = call.getString("base64");
        if (rawBase64 == null || rawBase64.trim().isEmpty()) {
            call.reject("未收到截图图片数据（base64 为空）");
            return;
        }

        // Strip optional data URL prefix (e.g. data:image/png;base64,...)
        String cleanBase64 = rawBase64.trim();
        int commaIdx = cleanBase64.indexOf(',');
        if (commaIdx != -1) {
            cleanBase64 = cleanBase64.substring(commaIdx + 1);
        }

        final Bitmap bitmap;
        try {
            byte[] decoded = Base64.decode(cleanBase64, Base64.DEFAULT);
            bitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
        } catch (Exception e) {
            call.reject("截图 Base64 解码失败：" + e.getMessage());
            return;
        }

        if (bitmap == null || bitmap.getWidth() <= 0 || bitmap.getHeight() <= 0) {
            call.reject("无法解析图片内容，请确认上传的是有效的 JPG / PNG 截图");
            return;
        }

        final int width = bitmap.getWidth();
        final int height = bitmap.getHeight();
        final InputImage inputImage = InputImage.fromBitmap(bitmap, 0);

        // Bundled Chinese ML Kit recognizer (100% offline, no Play Services download needed)
        final TextRecognizer recognizer = TextRecognition.getClient(
            new ChineseTextRecognizerOptions.Builder().build()
        );

        recognizer.process(inputImage)
            .addOnSuccessListener(visionText -> {
                JSArray boxes = new JSArray();

                for (Text.TextBlock block : visionText.getTextBlocks()) {
                    for (Text.Line line : block.getLines()) {
                        String text = line.getText();
                        Rect box = line.getBoundingBox();
                        if (text == null || text.trim().isEmpty() || box == null) {
                            continue;
                        }

                        // Compute confidence score (ML Kit exposes line/element confidence when available)
                        float conf = line.getConfidence();
                        if (Float.isNaN(conf) || conf <= 0f) {
                            conf = 0.85f;
                        }

                        JSObject item = new JSObject();
                        item.put("text", text.trim());
                        item.put("left", box.left);
                        item.put("top", box.top);
                        item.put("right", box.right);
                        item.put("bottom", box.bottom);
                        item.put("confidence", Math.min(1.0, Math.max(0.0, conf)));
                        boxes.put(item);
                    }
                }

                JSObject result = new JSObject();
                result.put("imageWidth", width);
                result.put("imageHeight", height);
                result.put("engine", "mlkit-chinese-bundled");
                result.put("boxes", boxes);

                recognizer.close();
                bitmap.recycle();
                call.resolve(result);
            })
            .addOnFailureListener(e -> {
                recognizer.close();
                bitmap.recycle();
                call.reject("端侧中文 OCR 推理失败：" + (e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
            });
    }
}

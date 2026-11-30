package p.root;

import com.drew.imaging.ImageMetadataReader;
import com.drew.metadata.exif.ExifIFD0Directory;
import org.springframework.stereotype.Component;

import javax.imageio.ImageIO;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Semaphore;

@Component
public final class BlobImageProcessor {
    public record Variant(int fieldId, int maxDimension) {}
    public record Plan(int sourceFieldId, int sourceMaxDimension, int maxPixels, List<Variant> variants) {}
    public record Output(byte[] data, String contentType, int width, int height) {}

    private final Semaphore permits = new Semaphore(2, true);

    public Map<Integer, Output> process(byte[] input, Plan plan) throws IOException {
        if (!permits.tryAcquire()) throw new IOException("Image processing capacity is busy");
        try {
            if (Thread.currentThread().isInterrupted()) throw new IOException("Image processing was cancelled");
            BufferedImage decoded;
            String format;
            try (var imageInput = ImageIO.createImageInputStream(new ByteArrayInputStream(input))) {
                if (imageInput == null) throw new IOException("Unsupported or invalid image");
                var readers = ImageIO.getImageReaders(imageInput);
                if (!readers.hasNext()) throw new IOException("Unsupported or invalid image");
                var reader = readers.next();
                try {
                    reader.setInput(imageInput, false, false);
                    format = reader.getFormatName().toLowerCase(Locale.ROOT);
                    if (!format.equals("jpeg") && !format.equals("jpg") && !format.equals("png") && !format.equals("webp")) {
                        throw new IOException("Only JPEG, PNG, and WebP images are supported");
                    }
                    if (format.equals("png") && declaresPngAnimation(input)) {
                        throw new IOException("Animated or multi-frame images are not supported");
                    }
                    int frames = reader.getNumImages(true);
                    if (frames != 1) throw new IOException("Animated or multi-frame images are not supported");
                    int width = reader.getWidth(0);
                    int height = reader.getHeight(0);
                    long pixels = Math.multiplyExact((long) width, height);
                    if (width <= 0 || height <= 0 || width > 16384 || height > 16384 || pixels > plan.maxPixels()) {
                        throw new IOException("Image dimensions exceed the published processing policy");
                    }
                    decoded = reader.read(0);
                    if (decoded == null) throw new IOException("Image decoder returned no image");
                } catch (ArithmeticException error) {
                    throw new IOException("Invalid image dimensions", error);
                } finally {
                    reader.dispose();
                }
            }
            decoded = orient(decoded, orientation(input));
            var requested = new ArrayList<Variant>();
            requested.add(new Variant(plan.sourceFieldId(), plan.sourceMaxDimension()));
            requested.addAll(plan.variants());
            var result = new LinkedHashMap<Integer, Output>();
            for (var variant : requested) {
                if (Thread.currentThread().isInterrupted()) throw new IOException("Image processing was cancelled");
                var normalized = normalize(decoded, variant.maxDimension());
                boolean alpha = normalized.getColorModel().hasAlpha();
                String outputFormat = alpha ? "png" : "jpeg";
                var bytes = new ByteArrayOutputStream();
                if (!ImageIO.write(normalized, outputFormat, bytes)) throw new IOException("Image encoder is unavailable");
                result.put(variant.fieldId(), new Output(bytes.toByteArray(), alpha ? "image/png" : "image/jpeg",
                        normalized.getWidth(), normalized.getHeight()));
            }
            return result;
        } finally {
            permits.release();
        }
    }

    private boolean declaresPngAnimation(byte[] input) throws IOException {
        byte[] signature = {(byte) 137, 80, 78, 71, 13, 10, 26, 10};
        if (input.length < signature.length) return false;
        for (int index = 0; index < signature.length; index++) if (input[index] != signature[index]) return false;
        int position = signature.length;
        while (position + 12 <= input.length) {
            long length = ((long) (input[position] & 0xff) << 24) |
                    ((long) (input[position + 1] & 0xff) << 16) |
                    ((long) (input[position + 2] & 0xff) << 8) |
                    (input[position + 3] & 0xffL);
            long end = position + 12L + length;
            if (end > input.length) throw new IOException("Unsupported or invalid image");
            if (input[position + 4] == 'a' && input[position + 5] == 'c' &&
                    input[position + 6] == 'T' && input[position + 7] == 'L') return true;
            if ((input[position + 4] == 'I' && input[position + 5] == 'D' &&
                    input[position + 6] == 'A' && input[position + 7] == 'T') ||
                    (input[position + 4] == 'I' && input[position + 5] == 'E' &&
                            input[position + 6] == 'N' && input[position + 7] == 'D')) return false;
            position = (int) end;
        }
        return false;
    }

    private int orientation(byte[] input) {
        try {
            var metadata = ImageMetadataReader.readMetadata(new ByteArrayInputStream(input), input.length);
            var directory = metadata.getFirstDirectoryOfType(ExifIFD0Directory.class);
            Integer value = directory == null ? null : directory.getInteger(ExifIFD0Directory.TAG_ORIENTATION);
            return value != null && value >= 1 && value <= 8 ? value : 1;
        } catch (Exception ignored) {
            return 1;
        }
    }

    private BufferedImage orient(BufferedImage source, int orientation) {
        int width = source.getWidth();
        int height = source.getHeight();
        boolean swap = orientation >= 5 && orientation <= 8;
        var destination = new BufferedImage(swap ? height : width, swap ? width : height,
                source.getColorModel().hasAlpha() ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        AffineTransform transform = switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> new AffineTransform();
        };
        Graphics2D graphics = destination.createGraphics();
        try {
            graphics.drawImage(source, transform, null);
        } finally {
            graphics.dispose();
        }
        return destination;
    }

    private BufferedImage normalize(BufferedImage source, int maxDimension) {
        double scale = Math.min(1d, (double) maxDimension / Math.max(source.getWidth(), source.getHeight()));
        int width = Math.max(1, (int) Math.round(source.getWidth() * scale));
        int height = Math.max(1, (int) Math.round(source.getHeight() * scale));
        var result = new BufferedImage(width, height,
                source.getColorModel().hasAlpha() ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D graphics = result.createGraphics();
        try {
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            graphics.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            graphics.setRenderingHint(RenderingHints.KEY_COLOR_RENDERING, RenderingHints.VALUE_COLOR_RENDER_QUALITY);
            graphics.drawImage(source, 0, 0, width, height, null);
        } finally {
            graphics.dispose();
        }
        return result;
    }
}

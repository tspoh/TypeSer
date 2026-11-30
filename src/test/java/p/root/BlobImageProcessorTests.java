package p.root;

import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BlobImageProcessorTests {
    @Test void processesJpegOrientationAndGeneratesBoundedVariantsWithoutMetadata() throws Exception {
        var source = new BufferedImage(2, 3, BufferedImage.TYPE_INT_RGB);
        source.setRGB(0, 0, Color.RED.getRGB());
        var encoded = new ByteArrayOutputStream();
        ImageIO.write(source, "jpeg", encoded);
        byte[] oriented = withExifOrientation(encoded.toByteArray(), 6);

        var output = new BlobImageProcessor().process(oriented,
                new BlobImageProcessor.Plan(10, 100, 100, List.of(new BlobImageProcessor.Variant(11, 2))));

        assertThat(output).containsOnlyKeys(10, 11);
        assertThat(output.get(10).contentType()).isEqualTo("image/jpeg");
        assertThat(output.get(10).width()).isEqualTo(3);
        assertThat(output.get(10).height()).isEqualTo(2);
        assertThat(output.get(11).width()).isEqualTo(2);
        assertThat(output.get(11).height()).isEqualTo(1);
        assertThat(new String(output.get(10).data(), StandardCharsets.ISO_8859_1)).doesNotContain("Exif");
    }

    @Test void preservesAlphaAsPngAndDoesNotUpscale() throws Exception {
        var source = new BufferedImage(2, 1, BufferedImage.TYPE_INT_ARGB);
        source.setRGB(0, 0, 0x4000ff00);
        var encoded = new ByteArrayOutputStream();
        ImageIO.write(source, "png", encoded);

        var output = new BlobImageProcessor().process(encoded.toByteArray(),
                new BlobImageProcessor.Plan(20, 1920, 10, List.of(new BlobImageProcessor.Variant(21, 320))));

        assertThat(output.get(20).contentType()).isEqualTo("image/png");
        assertThat(output.get(20).width()).isEqualTo(2);
        assertThat(output.get(21).width()).isEqualTo(2);
        assertThat(ImageIO.read(new java.io.ByteArrayInputStream(output.get(21).data())).getColorModel().hasAlpha()).isTrue();
    }

    @Test void decodesRealWebpBytesAndRejectsInvalidOrOversizedImages() throws Exception {
        byte[] webp = Base64.getDecoder().decode("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA");
        var processor = new BlobImageProcessor();
        var output = processor.process(webp, new BlobImageProcessor.Plan(30, 320, 10, List.of()));
        assertThat(output.get(30).width()).isEqualTo(1);
        assertThat(output.get(30).height()).isEqualTo(1);
        assertThatThrownBy(() -> processor.process("<svg/>".getBytes(StandardCharsets.UTF_8),
                new BlobImageProcessor.Plan(30, 320, 10, List.of()))).hasMessageContaining("Unsupported or invalid image");
        assertThatThrownBy(() -> processor.process("<html>not an image</html>".getBytes(StandardCharsets.UTF_8),
                new BlobImageProcessor.Plan(30, 320, 10, List.of()))).hasMessageContaining("Unsupported or invalid image");
        assertThatThrownBy(() -> processor.process(java.util.Arrays.copyOf(webp, 12),
                new BlobImageProcessor.Plan(30, 320, 10, List.of()))).hasMessageContaining("Unsupported or invalid image");

        var large = new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB);
        var encoded = new ByteArrayOutputStream();
        ImageIO.write(large, "png", encoded);
        assertThatThrownBy(() -> processor.process(encoded.toByteArray(),
                new BlobImageProcessor.Plan(30, 320, 15, List.of()))).hasMessageContaining("dimensions exceed");
    }

    @Test void rejectsAnimatedPngWhenTheJdkReaderReportsOneImage() {
        byte[] animatedPng = Base64.getDecoder().decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAoAAAAGCAYAAAD68A/GAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAAKAAAABgAAAAAAAAAAAAEACgAAa4mk5gAAABZJREFUeJxj/M/A8J+BCMBEjKKhohAA6+ICCvR3hYEAAAAaZmNUTAAAAAEAAAAKAAAABgAAAAAAAAAAAAEACgAA8PpOMgAAABpmZEFUAAAAAnicY2T4z/CfgQjARIyioaIQAOrjAgo4lzHkAAAAAElFTkSuQmCC");

        assertThatThrownBy(() -> new BlobImageProcessor().process(animatedPng,
                new BlobImageProcessor.Plan(40, 320, 100, List.of())))
                .hasMessageContaining("Animated or multi-frame images are not supported");
    }

    private byte[] withExifOrientation(byte[] jpeg, int orientation) {
        byte[] exif = new byte[]{
                (byte) 0xff, (byte) 0xe1, 0x00, 0x22,
                'E', 'x', 'i', 'f', 0, 0,
                'M', 'M', 0, 0x2a, 0, 0, 0, 8,
                0, 1,
                0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, (byte) orientation, 0, 0,
                0, 0, 0, 0
        };
        byte[] result = new byte[jpeg.length + exif.length];
        System.arraycopy(jpeg, 0, result, 0, 2);
        System.arraycopy(exif, 0, result, 2, exif.length);
        System.arraycopy(jpeg, 2, result, 2 + exif.length, jpeg.length - 2);
        return result;
    }
}

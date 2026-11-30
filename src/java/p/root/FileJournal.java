package p.root;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.function.Consumer;

/** Unwired synchronous event append/read. A recorded message does not establish a database outcome. */
public final class FileJournal implements AutoCloseable {
    public record Source(String systemIdentifier, String databaseOid, String schema) {
        public Source {
            JournalProtocol.unsigned(systemIdentifier, 64); JournalProtocol.unsigned(databaseOid, 32);
            if (systemIdentifier.equals("0") || databaseOid.equals("0")) throw new IllegalArgumentException("Missing journal source identity");
            JournalProtocol.requireSchema(schema);
        }
    }

    /** Sequence identifies a file record; it is not the order of business transactions. */
    public record Receipt(long sequence, Instant recordedAt, JournalProtocol.Event event) {
        public Receipt {
            if (sequence < 1) throw new IllegalArgumentException("Invalid journal sequence");
            Objects.requireNonNull(recordedAt); Objects.requireNonNull(event);
        }
    }

    @FunctionalInterface
    interface IoCheck { void before(String boundary) throws IOException; }

    private final Source source;
    private final Path directory;
    private final long rotationBytes;
    private final IoCheck io;
    private final JournalProtocol protocol = new JournalProtocol();
    private final ObjectMapper mapper = new ObjectMapper(JsonFactory.builder().build())
            .enable(JsonParser.Feature.STRICT_DUPLICATE_DETECTION)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private FileChannel lockChannel;
    private FileLock lock;
    private FileChannel segment;
    private int segmentNumber;
    private long sequence;
    private IOException failure;
    private IOException cleanupFailure;
    private boolean closed;

    public FileJournal(Path projectRoot, Source source) throws IOException {
        this(projectRoot, source, 67_108_864L);
    }

    public FileJournal(Path projectRoot, Source source, long rotationBytes) throws IOException {
        this(projectRoot, source, rotationBytes, boundary -> {});
    }

    FileJournal(Path projectRoot, Source source, long rotationBytes, IoCheck io) throws IOException {
        this(source, projectDirectory(projectRoot), rotationBytes, io);
    }

    static FileJournal inDirectory(Path directory, Source source) throws IOException {
        return new FileJournal(source, directory, 67_108_864L, boundary -> {});
    }

    private static Path projectDirectory(Path projectRoot) throws IOException {
        var root = projectRoot.toAbsolutePath().normalize();
        physicalDirectory(root);
        return childDirectory(childDirectory(root, ".local"), "journal");
    }

    private static Path childDirectory(Path parent, String name) throws IOException {
        var child = parent.resolve(name);
        if (!parent.equals(child.normalize().getParent())) throw new IOException("Journal path escaped its parent");
        try { Files.createDirectory(child); }
        catch (java.nio.file.FileAlreadyExistsException present) { /* Validate the existing path below. */ }
        physicalDirectory(child);
        return child;
    }

    private FileJournal(Source source, Path journalDirectory, long rotationBytes, IoCheck io) throws IOException {
        this.source = Objects.requireNonNull(source); this.io = Objects.requireNonNull(io);
        if (rotationBytes < 1024) throw new IllegalArgumentException("Journal segment bound is too small");
        this.rotationBytes = rotationBytes;
        var root = journalDirectory.toAbsolutePath().normalize();
        physicalDirectory(root);
        var current = root;
        for (var name : List.of(source.systemIdentifier(), source.databaseOid(), source.schema())) {
            current = childDirectory(current, name);
        }
        directory = current;
        try {
            var lockPath = directory.resolve("writer.lock");
            if (Files.exists(lockPath, LinkOption.NOFOLLOW_LINKS)) physicalFile(lockPath);
            lockChannel = FileChannel.open(lockPath, StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
            physicalFile(lockPath);
            try { lock = lockChannel.tryLock(); }
            catch (OverlappingFileLockException owned) { throw new IOException("Journal already has a writer"); }
            if (lock == null) throw new IOException("Journal already has a writer");
            var segments = segments();
            for (var file : segments) {
                int number = Integer.parseInt(file.getFileName().toString().substring(7, 13));
                if (number != segmentNumber + 1) throw new IOException("Journal segment sequence is discontinuous");
                sequence = replay(file, number, sequence, receipt -> {}); segmentNumber = number;
            }
            if (segments.isEmpty()) openNext();
            else segment = FileChannel.open(segments.getLast(), StandardOpenOption.WRITE, StandardOpenOption.APPEND, LinkOption.NOFOLLOW_LINKS);
        } catch (IOException | RuntimeException error) {
            try { close(); } catch (IOException cleanup) { if (error != cleanup) error.addSuppressed(cleanup); }
            throw error;
        }
    }

    public synchronized Receipt append(JournalProtocol.Event event) throws IOException {
        healthy();
        Objects.requireNonNull(event);
        requireContext(event.context());
        if (sequence == Long.MAX_VALUE) throw new IOException("Journal sequence is exhausted");
        var receipt = new Receipt(sequence + 1, Instant.now(), event);
        var record = new LinkedHashMap<String, Object>();
        record.put("sequence", receipt.sequence()); record.put("recorded_at", receipt.recordedAt().toString());
        record.put("event", mapper.readTree(protocol.encode(event)));
        persist(record);
        return receipt;
    }

    /** Records in local append order, without event aggregation or transaction finalization. */
    public synchronized List<Receipt> read() throws IOException {
        healthy();
        try {
            var records = new ArrayList<Receipt>();
            long lastSequence = 0;
            int lastSegment = 0;
            for (var file : segments()) {
                int number = Integer.parseInt(file.getFileName().toString().substring(7, 13));
                if (number != lastSegment + 1) throw new IOException("Journal segment sequence is discontinuous");
                lastSequence = replay(file, number, lastSequence, records::add);
                lastSegment = number;
            }
            if (lastSegment != segmentNumber || lastSequence != sequence) throw new IOException("Journal changed during read");
            return List.copyOf(records);
        } catch (IOException error) {
            failure = error;
            throw error;
        }
    }

    public synchronized void flush() throws IOException {
        healthy();
        try { force(); }
        catch (IOException error) { failure = error; throw error; }
    }

    public synchronized Optional<IOException> failure() { return Optional.ofNullable(failure); }

    @Override public synchronized void close() throws IOException {
        if (closed) { if (failure != null) throw incompleteClose(); return; }
        IOException error = null;
        if (segment != null) {
            try { force(); } catch (IOException problem) { if (problem != failure) error = combine(error, problem); }
            try { io.before("close"); } catch (IOException problem) { if (problem != failure) error = combine(error, problem); }
            try { segment.close(); } catch (IOException problem) { if (problem != failure) error = combine(error, problem); }
        }
        if (lock != null) try { lock.release(); } catch (IOException problem) { if (problem != failure) error = combine(error, problem); }
        if (lockChannel != null) try { lockChannel.close(); } catch (IOException problem) { if (problem != failure) error = combine(error, problem); }
        closed = true; cleanupFailure = error;
        if (failure == null) failure = error;
        if (failure != null) throw incompleteClose();
    }

    private IOException incompleteClose() {
        // Always fresh: rethrowing the body's IOException makes try-with-resources self-suppress.
        // The earlier operation failure remains available through failure(), not a circular cause.
        return new IOException("Journal close incomplete; journal has failed", cleanupFailure);
    }

    private void healthy() throws IOException {
        if (failure != null) throw failure;
        if (closed) throw new IOException("Journal is closed");
    }

    private void persist(Map<String, Object> record) throws IOException {
        var bytes = line(record);
        if (bytes.length > 16_778_240 || header(segmentNumber + 1).length + bytes.length > rotationBytes)
            throw new IOException("Journal record exceeds its segment bound");
        try {
            physicalDirectory(directory);
            physicalFile(segmentPath(segmentNumber));
            if (segment.size() + bytes.length > rotationBytes) {
                force(); io.before("close"); segment.close(); segment = null; openNext();
            }
            io.before("append"); write(bytes); io.before("after_write");
            sequence++;
        } catch (IOException error) { failure = error; throw error; }
    }

    private void force() throws IOException { io.before("force"); segment.force(true); }

    private void openNext() throws IOException {
        if (segmentNumber >= 999999) throw new IOException("Journal segment numbering is exhausted");
        int number = segmentNumber + 1;
        physicalDirectory(directory);
        segment = FileChannel.open(segmentPath(number), StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
        physicalFile(segmentPath(number));
        segmentNumber = number;
        write(header(number));
    }

    private Path segmentPath(int number) { return directory.resolve("events-" + String.format(java.util.Locale.ROOT, "%06d", number) + ".jsonl"); }

    private byte[] header(int number) throws IOException {
        return line(Map.of("format", "typeser.event-journal/1", "segment", number,
                "system_identifier", source.systemIdentifier(), "database_oid", source.databaseOid(), "schema", source.schema()));
    }

    private byte[] line(Object record) throws IOException {
        return (mapper.writeValueAsString(record) + "\n").getBytes(StandardCharsets.UTF_8);
    }

    private void write(byte[] bytes) throws IOException {
        var buffer = ByteBuffer.wrap(bytes);
        while (buffer.hasRemaining()) {
            if (segment.write(buffer) <= 0) throw new IOException("Journal write made no progress");
        }
    }

    private void requireContext(JournalProtocol.Context context) throws IOException {
        if (!source.schema().equals(context.schema())) throw new IOException("Journal configuration identity mismatch");
    }

    private List<Path> segments() throws IOException {
        physicalDirectory(directory);
        var segments = new ArrayList<Path>();
        try (var files = Files.newDirectoryStream(directory)) {
            for (var file : files) {
                if (file.getFileName().toString().equals("writer.lock")) continue;
                if (!file.getFileName().toString().matches("events-[0-9]{6}\\.jsonl"))
                    throw new IOException("Unexpected journal directory entry");
                physicalFile(file); segments.add(file);
            }
        }
        segments.sort(Comparator.comparing(path -> path.getFileName().toString()));
        return segments;
    }

    private long replay(Path file, int number, long lastSequence, Consumer<Receipt> sink) throws IOException {
        physicalFile(file);
        try (var input = new BufferedInputStream(Files.newInputStream(file, LinkOption.NOFOLLOW_LINKS))) {
            var first = readLine(input);
            if (first == null) throw new IOException("Journal header is missing");
            var h = mapper.readTree(first);
            JournalProtocol.keys(h, Set.of("format", "segment", "system_identifier", "database_oid", "schema"));
            if (!"typeser.event-journal/1".equals(JournalProtocol.text(h, "format", false))
                    || JournalProtocol.integer(h, "segment") != number
                    || !source.equals(new Source(JournalProtocol.text(h, "system_identifier", false),
                    JournalProtocol.text(h, "database_oid", false), JournalProtocol.text(h, "schema", false))))
                throw new IOException("Journal header/source identity mismatch");
            String line;
            while ((line = readLine(input)) != null) {
                var receipt = replayRecord(mapper.readTree(line), lastSequence);
                sink.accept(receipt);
                lastSequence = receipt.sequence();
            }
            return lastSequence;
        } catch (com.fasterxml.jackson.core.JsonProcessingException | RuntimeException invalid) {
            // No repair, truncation or exposing payloads through parser diagnostics.
            throw new IOException("Journal replay failed: invalid record, identity or sequence");
        }
    }

    private Receipt replayRecord(JsonNode node, long lastSequence) throws IOException {
        JournalProtocol.keys(node, Set.of("sequence", "recorded_at", "event"));
        var seq = node.get("sequence");
        if (seq == null || !seq.isIntegralNumber() || !seq.canConvertToLong() || lastSequence == Long.MAX_VALUE || seq.longValue() != lastSequence + 1)
            throw new IOException("Invalid journal record sequence");
        var recordedAt = Instant.parse(JournalProtocol.text(node, "recorded_at", false));
        var payload = node.get("event");
        var context = new JournalProtocol.Context(source.schema());
        var event = protocol.parse(mapper.writeValueAsString(payload), context);
        return new Receipt(seq.longValue(), recordedAt, event);
    }

    private String readLine(BufferedInputStream input) throws IOException {
        var bytes = new ByteArrayOutputStream();
        while (true) {
            int value = input.read();
            if (value == -1) {
                if (bytes.size() == 0) return null;
                throw new IOException("Incomplete journal record");
            }
            if (value == '\n') break;
            // Keep the same whole-line budget as append, including its final LF.
            if (bytes.size() >= 16_778_239) throw new IOException("Journal record exceeds its bound");
            bytes.write(value);
        }
        return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
    }

    private static void physicalDirectory(Path path) throws IOException {
        if (!Files.isDirectory(path, LinkOption.NOFOLLOW_LINKS) || !path.toRealPath().equals(path))
            throw new IOException("Journal directory must be physical");
        for (var parent = path.getParent(); parent != null; parent = parent.getParent()) {
            if (Files.isSymbolicLink(parent) || !parent.toRealPath().equals(parent)) throw new IOException("Linked journal ancestor");
        }
    }

    private static void physicalFile(Path path) throws IOException {
        if (!Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) || !path.toRealPath().equals(path))
            throw new IOException("Journal file must be physical");
    }

    private static IOException combine(IOException first, IOException next) {
        if (first == null) return next;
        if (first != next) first.addSuppressed(next);
        return first;
    }
}

package p.root;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.Semaphore;

/**
 * Transparent TCP gateway from a dedicated Java process port to PostgreSQL.
 * PostgreSQL authentication and TLS stay end-to-end between the client and PostgreSQL.
 */
@Component
public class PgTcpGateway implements SmartLifecycle {
    private final Logger log = LoggerFactory.getLogger(PgTcpGateway.class);
    private final Object lifecycleMonitor = new Object();
    private final Set<Socket> openSockets = ConcurrentHashMap.newKeySet();

    @Value("${pg-gateway.enabled:false}")
    private boolean enabled;

    @Value("${pg-gateway.bind-address:0.0.0.0}")
    private String bindAddress;

    @Value("${pg-gateway.port:15432}")
    private int port;

    @Value("${pg-gateway.target-host:}")
    private String targetHost;

    @Value("${pg-gateway.target-port:5432}")
    private int targetPort;

    @Value("${pg-gateway.connect-timeout-ms:10000}")
    private int connectTimeoutMs;

    @Value("${pg-gateway.max-connections:2}")
    private int maxConnections;

    private volatile boolean running;
    private ServerSocket listener;
    private ExecutorService connectionExecutor;
    private Semaphore connectionPermits;
    private Thread acceptThread;

    @Override
    public void start() {
        synchronized (lifecycleMonitor) {
            if (running || !enabled) return;

            validateConfiguration();
            ServerSocket newListener = null;
            ExecutorService newExecutor = null;
            try {
                newListener = new ServerSocket();
                newListener.setReuseAddress(true);
                newListener.bind(new InetSocketAddress(InetAddress.getByName(bindAddress), port));
                newExecutor = Executors.newThreadPerTaskExecutor(
                        Thread.ofVirtual().name("pg-gateway-connection-", 0).factory()
                );

                listener = newListener;
                connectionExecutor = newExecutor;
                connectionPermits = new Semaphore(maxConnections);
                running = true;
                var activeListener = newListener;
                acceptThread = Thread.ofPlatform()
                        .name("pg-gateway-accept")
                        .start(() -> acceptConnections(activeListener));
                log.info("PostgreSQL TCP gateway listening on {}:{} and forwarding to {}:{}",
                        bindAddress, port, targetHost, targetPort);
            } catch (IOException e) {
                closeQuietly(newListener);
                if (newExecutor != null) newExecutor.shutdownNow();
                throw new IllegalStateException("Cannot start PostgreSQL TCP gateway", e);
            }
        }
    }

    private void validateConfiguration() {
        if (bindAddress == null || bindAddress.isBlank()) {
            throw new IllegalStateException("pg-gateway.bind-address must not be blank");
        }
        if (targetHost == null || targetHost.isBlank()) {
            throw new IllegalStateException("pg-gateway.target-host must be set when the gateway is enabled");
        }
        validatePort("pg-gateway.port", port);
        validatePort("pg-gateway.target-port", targetPort);
        if (connectTimeoutMs <= 0) {
            throw new IllegalStateException("pg-gateway.connect-timeout-ms must be positive");
        }
        if (maxConnections <= 0) {
            throw new IllegalStateException("pg-gateway.max-connections must be positive");
        }
    }

    private void validatePort(String property, int value) {
        if (value < 1 || value > 65535) {
            throw new IllegalStateException(property + " must be between 1 and 65535");
        }
    }

    private void acceptConnections(ServerSocket activeListener) {
        while (running && !activeListener.isClosed()) {
            Socket client = null;
            boolean permitAcquired = false;
            try {
                client = activeListener.accept();
                if (!running) {
                    closeQuietly(client);
                    return;
                }
                if (!connectionPermits.tryAcquire()) {
                    log.warn("PostgreSQL TCP gateway rejected a connection because the limit of {} is reached",
                            maxConnections);
                    closeQuietly(client);
                    continue;
                }
                permitAcquired = true;
                configureSocket(client);
                openSockets.add(client);
                var acceptedClient = client;
                connectionExecutor.execute(() -> handleConnection(acceptedClient));
                client = null;
                permitAcquired = false;
            } catch (SocketException e) {
                if (running && !activeListener.isClosed()) {
                    log.error("PostgreSQL TCP gateway accept failed", e);
                }
            } catch (RejectedExecutionException e) {
                if (running) log.error("PostgreSQL TCP gateway could not schedule a connection", e);
            } catch (IOException e) {
                if (running) log.error("PostgreSQL TCP gateway accept failed", e);
            } finally {
                if (client != null) openSockets.remove(client);
                closeQuietly(client);
                if (permitAcquired) connectionPermits.release();
            }
        }
    }

    private void handleConnection(Socket client) {
        Socket upstream = new Socket();
        Thread clientToPostgres = null;
        try {
            if (!running) return;
            configureSocket(upstream);
            upstream.connect(new InetSocketAddress(targetHost, targetPort), connectTimeoutMs);
            openSockets.add(upstream);
            if (!running) return;

            var connectedUpstream = upstream;
            clientToPostgres = Thread.ofVirtual()
                    .name("pg-gateway-client-to-postgres")
                    .start(() -> relay(client, connectedUpstream));
            relay(connectedUpstream, client);
        } catch (IOException e) {
            if (running) log.warn("PostgreSQL TCP gateway could not connect to {}:{}: {}",
                    targetHost, targetPort, e.getMessage());
        } finally {
            closeQuietly(client);
            closeQuietly(upstream);
            openSockets.remove(client);
            openSockets.remove(upstream);
            if (clientToPostgres != null) {
                try {
                    clientToPostgres.join(1000);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                }
            }
            connectionPermits.release();
        }
    }

    private void relay(Socket source, Socket destination) {
        try {
            source.getInputStream().transferTo(destination.getOutputStream());
            destination.shutdownOutput();
        } catch (IOException e) {
            closeQuietly(source);
            closeQuietly(destination);
        }
    }

    private void configureSocket(Socket socket) throws SocketException {
        socket.setKeepAlive(true);
        socket.setTcpNoDelay(true);
    }

    @Override
    public void stop() {
        synchronized (lifecycleMonitor) {
            if (!running) return;
            running = false;
            closeQuietly(listener);
            openSockets.forEach(this::closeQuietly);
            openSockets.clear();
            if (connectionExecutor != null) connectionExecutor.shutdownNow();
            log.info("PostgreSQL TCP gateway stopped");
        }
    }

    @Override
    public void stop(Runnable callback) {
        stop();
        callback.run();
    }

    @Override
    public boolean isRunning() {
        return running;
    }

    private void closeQuietly(ServerSocket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private void closeQuietly(Socket socket) {
        if (socket == null) return;
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }
}

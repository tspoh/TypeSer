package p.root;


import lombok.Getter;

@Getter
public class Errors extends RuntimeException {
    public static class ErrorCritical extends RuntimeException {
        ErrorCode errorCode;

        public ErrorCritical(ErrorCode errorCode, String detailMessage) {
            super(detailMessage);
            this.errorCode = errorCode;
        }
    }

    @Getter
    public enum ErrorCode {

        WRONG_PROTOCOL(1003, "Wrong protocol"),
        WRONG_CORE_SITE(1004, "Wrong core site"),
        WRONG_CORE_SITE_API(1005, "Wrong core site api"),
        TODO(1006, "TODO"),
        UNSECURE(1007, "UNSECURE"),
        ;

        private final int code;
        private final String message;

        ErrorCode(int code, String message) {
            this.code = code;
            this.message = message;
        }

    }

}

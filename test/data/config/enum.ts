/*
 * An enum is syntax Node cannot strip, so this file loads only through
 * locter's transpiling fallback.
 */
enum Host {
    LOCAL = 'enum-host',
}

export default { host: Host.LOCAL };

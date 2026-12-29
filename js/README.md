# Headless

## Differences from @xterm/headless 6.0.0

- A rejected parser handler reports the error on a microtask and continues with the next handler. The slow-handler warning does not report it a second time as an unhandled rejection.
- The five-second warning timer is cancelled when the handler settles, so it does not keep Node running.

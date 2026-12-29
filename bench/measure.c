// measure OUT COMMAND...: runs COMMAND and writes its wall seconds, CPU seconds and peak memory in KB to OUT.
// A small process between Python and the program, else Python's own memory would be the least there is.
#include <stdio.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static double seconds(struct timeval t) { return t.tv_sec + t.tv_usec / 1e6; }

int main(int argc, char **argv) {
    if (argc < 3) return 2;
    struct timespec from, to;
    clock_gettime(CLOCK_MONOTONIC, &from);
    pid_t p = fork();
    if (p == 0) { execv(argv[2], argv + 2); _exit(127); }
    int status;
    struct rusage r;
    if (p < 0 || wait4(p, &status, 0, &r) < 0) return 2;
    clock_gettime(CLOCK_MONOTONIC, &to);
    FILE *f = fopen(argv[1], "w");
    if (!f) return 2;
    fprintf(f, "%.6f %.6f %ld\n", (to.tv_sec - from.tv_sec) + (to.tv_nsec - from.tv_nsec) / 1e9, seconds(r.ru_utime) + seconds(r.ru_stime), r.ru_maxrss);
    fclose(f);
    return status != 0;
}

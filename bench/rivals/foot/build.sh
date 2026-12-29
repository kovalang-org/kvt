#!/bin/sh
# foot's terminal core and the wrapper, nothing of its window: build.sh release|pgo|dev, in a directory with foot/ and main.c. Makes ./vt.
# The flags are the ones foot's meson.build and INSTALL.md give: release is "Performance optimized, non-PGO" (-O3, LTO); pgo compiles everything
# twice, trained in between by foot's own script and its own pgo/pgo.c; dev is meson's default build type.
# fcft, tllist, utf8proc and wayland-protocols are built before, into FOOT_DEPS (setup.py). terminal.c and selection.c call fcft and the wayland client library in a few
# places this program never reaches; they are linked, their code is not part of foot.
set -e
CORE='terminal grid selection vt csi osc dcs sixel composed base64 cursor-shape uri hsl misc char32 xmalloc xsnprintf log debug srgb primary-selection-unstable-v1'
D=${FOOT_DEPS:?}; J=${JOBS:-4}; export LD_LIBRARY_PATH=$D/lib64:$D/lib
export PKG_CONFIG_PATH=$D/lib64/pkgconfig:$D/lib/pkgconfig:$D/share/pkgconfig
mkdir -p gen
P=$D/share/wayland-protocols; X=$(sed -n '/^wl_proto_xml = \[/,/^foreach prot/p' foot/meson.build | grep -o "'[^']*\.xml'" | tr -d "'")
for x in $X; do wayland-scanner client-header $P/$x gen/$(basename $x .xml).h; done
wayland-scanner private-code $P/unstable/primary-selection/primary-selection-unstable-v1.xml gen/primary-selection-unstable-v1.c   # one table selection.c names
LC_ALL=C foot/generate-version.sh 1.29.0 foot gen/version.h
python3 foot/scripts/generate-builtin-terminfo.py @default_terminfo@ foot/foot.info foot gen/foot-terminfo.h
python3 foot/scripts/generate-emoji-variation-sequences.py foot/unicode/emoji-variation-sequences.txt gen/emoji-variation-sequences.h
python3 foot/scripts/srgb.py gen/srgb.c gen/srgb.h
F="-std=c11 -D_FILE_OFFSET_BITS=64 -D_GNU_SOURCE=200809L -DMEMFD_CREATE -DEXECVPE -DSIGABBREV_NP -DFOOT_DEFAULT_TERM=\"foot\" -DFOOT_IME_ENABLED=1
 -DFOOT_GRAPHEME_CLUSTERING=1 -DHAVE_PIXMAN_RGBA_16 -DHAVE_XDG_TOPLEVEL_TAG=1 -DHAVE_EXT_BACKGROUND_EFFECT=1 -fstrict-aliasing
 -Igen -Ifoot $(pkg-config --cflags fcft tllist pixman-1 wayland-client xkbcommon libutf8proc)"
O='-O3 -flto=auto -DNDEBUG -fno-asynchronous-unwind-tables'
all() { # all OUT MAIN FLAGS: the core and one main file into OUT
    mkdir -p o; for f in $CORE; do [ -f foot/$f.c ] && echo foot/$f.c || echo gen/$f.c; done | (cat; echo $2) |
        xargs -P $J -I{} sh -c 'gcc '"$(echo "$F $3" | sed 's/"/\\"/g' | tr '\n' ' ')"' -c {} -o o/$(basename {} .c).o'
    gcc $3 o/*.o -o $1 -L$D/lib64 -L$D/lib -Wl,-rpath,$D/lib64:$D/lib -lfcft -lpixman-1 -lwayland-client -lutf8proc -lm; }
case $1 in
release) all vt main.c "$O" ;;
dev) all vt main.c '-O0 -g' ;;
pgo) all train foot/pgo/pgo.c "$O -fprofile-generate"
    foot/scripts/generate-alt-random-writes.py --rows=67 --cols=135 $(. foot/pgo/options; echo $script_options) stimuli
    ./train stimuli > /dev/null; rm -f o/*.o; all vt main.c "$O -fprofile-use -fprofile-correction -Wno-missing-profile" ;;
esac

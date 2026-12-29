// As example/zig-vt in ghostty: the module "ghostty-vt" with its default options (SIMD on). -Dsimd=false for the build without C++.
const std = @import("std");
pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});
    const simd = b.option(bool, "simd", "libghostty-vt's C++ SIMD code") orelse true;
    const features = b.option([]const u8, "vt-features", "as libghostty-vt's own option") orelse "";
    const mod = b.createModule(.{ .root_source_file = b.path("src/main.zig"), .target = target, .optimize = optimize });
    if (b.lazyDependency("ghostty", .{ .target = target, .optimize = optimize, .simd = simd, .@"vt-features" = features })) |dep| mod.addImport("ghostty-vt", dep.module("ghostty-vt"));
    b.installArtifact(b.addExecutable(.{ .name = "vt", .root_module = mod }));
}

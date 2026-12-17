//! Per-point kernels for plotly.js, compiled to WebAssembly.
//!
//! No allocator and no std: the JavaScript glue lays out every buffer in linear
//! memory and passes pointers. Each kernel repeats the floating point steps of the
//! JavaScript it replaces, so the output is identical, not only close.
#![no_std]

#[cfg(feature = "cluster")]
mod cluster;
#[cfg(feature = "distinct")]
mod distinct;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

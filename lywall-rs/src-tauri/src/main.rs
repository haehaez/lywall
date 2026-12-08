// Evita a janela de console no Windows na versão final. NÃO REMOVER.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    lywall_lib::run();
}

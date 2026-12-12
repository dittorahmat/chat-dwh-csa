# ADR 0001: Configurable LLM Provider (Gemini untuk PoC, On-Premise AI untuk Production)

- **Status**: Accepted
- **Date**: 2026-12-12

## Context

Chatbot DWH untuk PT CSAP membutuhkan LLM untuk menerjemahkan pertanyaan bahasa alami (Indonesia/campuran) menjadi SQL query (Text-to-SQL) dan merangkum hasilnya. Pada tahap demo/PoC, kecepatan iterasi dan kualitas penalaran sangat penting, sehingga **Google Gemini API** dipilih. Namun, pada tahap produksi di lingkungan enterprise CSAP, data dan inferensi AI perlu berjalan secara **on-premise** (misalnya menggunakan vLLM, Ollama, atau LM Studio) demi kepatuhan keamanan data.

## Decision

Membangun abstraksi `LLMProvider` di backend Hono dengan dua implementasi awal yang dipilih melalui environment variable (`LLM_PROVIDER`):
1. `GeminiProvider` untuk tahap PoC/demo.
2. `OpenAICompatibleProvider` (menggunakan `LLM_BASE_URL` dan `LLM_API_KEY`) untuk tahap produksi on-premise.

## Consequences

- **Positif**: Perpindahan dari cloud (Gemini) ke on-premise AI di fase produksi tidak memerlukan perubahan pada logika Text-to-SQL, Semantic Dictionary, maupun frontend.
- **Negatif**: Prompting dan *structured output* (JSON/SQL extraction) harus dijaga agar tetap kompatibel dengan model open-weight on-premise, tidak bergantung pada fitur proprietary Gemini saja.

# ABC LAB — Automated Publications Feed

Automated publication list generator for **ABC LAB (Advanced Battery Chemistry Laboratory, Kyung Hee University)**.

- **Daily Sync:** GitHub Actions runs `.github/workflows/update-publications.yml` daily at 03:00 KST, querying the OpenAlex API for new papers by Tae Hwa Hong and merging them with `data/publications.json`.
- **Journal Metrics:** Impact Factors and JCR rankings are maintained in `data/journal_metrics.json`.
- **Output:** `docs/index.html` is served via GitHub Pages and embedded in the ABC LAB Google Sites **Publications** page.

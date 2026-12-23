# Contributing to RadioMap Studio

Thank you for improving RadioMap Studio. Small, focused pull requests are easier to review and keep the project history understandable.

## Development setup

Use Python 3.9 or newer and Node.js 18 or newer for the syntax checks.

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
python app.py
```

Run the checks before opening a pull request.

```powershell
pytest -q
ruff check .
node --check static/app.js
node --check static/maps.js
node --check static/icons.js
```

## Pull requests

- Explain the user-visible problem and the chosen solution.
- Keep one logical change per pull request.
- Add or update tests for Python behavior.
- Keep local datasets, checkpoints, generated maps and credentials out of commits.
- Do not report demo physics output as a benchmark result.
- Use clear commit messages such as `Add health endpoint` or `Document dataset setup`.

A maintainer will review correctness, accessibility, privacy, reproducibility and documentation. Pull requests that change the UI should include a short before-and-after description and a verification note.

## Reporting issues

Please include the operating system, Python version, browser, exact command, expected behavior and the smallest reproducible input. Remove private paths, credentials and dataset samples before posting logs.

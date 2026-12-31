
# Subhajit Bag’s Portfolio

My personal site for high-performance AI infrastructure, search and retrieval, AI evaluation and reliability, and applied and agentic AI. The site is built as static HTML for GitHub Pages. Page content, navigation, and CV links work without JavaScript. AgentSearch generates executable query kernels and uses Web Workers for verification and benchmarking.

## Run locally

Use Python 3.13 for the site. Use Rust 1.85.1 and Node.js 22 or later for the playground build and benchmark.

```sh
python -m venv .venv
# Windows PowerShell
.venv/Scripts/Activate.ps1
# macOS or Linux
# source .venv/bin/activate
python -m pip install -r site/requirements.txt
python site/build.py
python -m http.server 8765 --bind 127.0.0.1 --directory _site
```

Open [the local preview](http://127.0.0.1:8765/). The build recreates the generated `_site/` directory and checks generated links, assets, and anchors. The static build can run the optimizer with the JavaScript reference oracle. To use the Rust oracle locally, build WebAssembly first.

## Build and test AgentSearch

From the repository root:

```sh
rustup toolchain install 1.85.1 --profile minimal --target wasm32-unknown-unknown
cargo +1.85.1 install wasm-bindgen-cli --version 0.2.100 --locked
cargo +1.85.1 test --manifest-path playground/Cargo.toml
cargo +1.85.1 build --manifest-path playground/Cargo.toml --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir playground/pkg --no-typescript playground/target/wasm32-unknown-unknown/release/workbench_search.wasm
node playground/benchmark.mjs
python site/build.py
```

Refresh the [local playground](http://127.0.0.1:8765/playground/) after rebuilding. The generated `playground/pkg/` and `_site/` directories are ignored by Git.

AgentSearch optimizes an inner join followed by grouped revenue aggregation. The workflow defines three independent physical choices, and the search engine supports greedy backtracking, beam, best-first, and UCT-based Monte Carlo tree search. The optimizer generates code from a bounded set of operator templates. It never executes operator code entered by a visitor.

Run `node playground/benchmark.mjs --js-only` for local checks without the WebAssembly build. CI also checks the Rust reference against the JavaScript reference, exercises all 24 generated plans and all four search strategies, and verifies scheduling and budgets. The browser records median kernel timings and the first counterexample, if any. Passing the verifier suite is an empirical result.

## GeoFusion data and replay

GeoFusion uses a small OpenStreetMap extract of Midtown Atlanta. Tagged lane counts serve as replay references. Camera frames, GPS samples, and survey lane counts are seeded simulations. The browser extracts lane markings from pixels, performs indexed map matching, and compares camera-only, voting, and confidence-aware strategies. Review annotations stay in the browser. MapLibre and H3 are pinned optional browser dependencies, with a Canvas map and local grid for offline operation.

Run `node playground/geofusion-test.mjs` to check the reference scenarios. To rebuild the ODbL street fixture from a fresh public extract, download the OSM XML using the URL in the fixture's `source` field and run `python scripts/build_geofusion_fixture.py INPUT.osm site/static/assets/site/geofusion/atlanta-roads.geojson`. Keep the public attribution when redistributing derived data.

## Edit content

| Location | Content |
| --- | --- |
| `site/content/profile.yml` | Profiles, CV link, education and experience timeline, publication details |
| `site/content/topics.yml` | Four areas of work and their project links |
| `site/content/work.yml` | Engineering case studies |
| `site/content/*.md` | Research, teaching, about, and web CV |
| `_posts/`, `_publications/`, `_portfolio/`, `_hackathons/` | Markdown articles and case studies with existing permalinks |
| `files/`, `images/` | CV and site media |
| `site/templates/`, `site/static/` | Shared HTML layouts, styles, and playground UI |
| `playground/src/` | Independent Rust reference query |
| `.github/workflows/workbench.yml` | Rust tests, AgentSearch integration checks, static build, and Pages deployment |

A post has a title, date, and permalink in its YAML header. Keep existing permalinks stable. Posts retired before this redesign retain redirects to the notebook. Site content is trusted Markdown and may include HTML. Use meaningful alternate text for images.

## Review and deploy

Review `feature/personal-website-v2` locally, or push the feature branch and open a pull request against `master`. The workflow builds the feature branch and uploads an artifact for review. It deploys only from `master`.

After review and approval, set the repository's **Settings → Pages → Build and deployment → Source** to **GitHub Actions**. Merge the reviewed pull request, then verify the workflow result and the published site, including the CV, notebook URLs, sitemap, and a completed AgentSearch run. If needed, run the workflow manually on `master` once the source setting is active. [GitHub Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

The former AcademicPages source remains in the repository for migration history. The new workflow publishes the contents of `_site/`. The original layout is also available in the backup checkpoint.

## Design references

The concept draws on Aditya Ghosh's computer-window framing, Bao To's hands-on experiments, Arthur Chen's attention to craft, Janus Tiu's exhibit format, Dan Hollick's illustrated explanations, Sagar Ghosh's clear project descriptions, and Julia Alvarenga's personal storytelling. The photo and research figures come from this site's existing assets. [Aditya](https://adityaghosh.dev/) · [Bao](https://www.baothiento.com/) · [Arthur](https://arthurchen.net/) · [Janus](https://www.janustiu.com/) · [Making Software](https://www.makingsoftware.com/) · [Sagar](https://codeofsagar.in/) · [Julia](https://www.juliaalvarenga.com/)

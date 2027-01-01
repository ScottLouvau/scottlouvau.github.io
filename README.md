# Relentless Optimizer
This repo contains my Relentless Optimizer blog, hosted at https://relentlessoptimizer.com.

Hosted by [CloudFlare Pages](https://pages.cloudflare.com/).
Written in [Markdown](https://daringfireball.net/projects/markdown/) in [Obsidian](https://obsidian.md/).
Built by a [Node script](prototype/README.md), with search from [phrase-search](https://github.com/ScottLouvau/phrase-search).

**The live site is still the old Hugo build of the `release` branch.** Hugo cannot build `main` any more, so do not push `main` to `release` until the [GitHub Action](.github/workflows/gh-pages.yml) runs the Node script.

| | |
| --- | --- |
| [content](content) | Posts, in the folders that the site shows. Their images are in img/ and downloads in files/ |
| [static](static) | Copied to the site as it is |
| [prototype](prototype/README.md) | The build, and the code that only the blog needs |
| phrase-search | A submodule with the search, Markdown renderer and styles |

```sh
git clone --recurse-submodules https://github.com/ScottLouvau/scottlouvau.github.io.git
cd scottlouvau.github.io/prototype
npm run build && npm run serve      # http://localhost:3966/
```

## Update phrase-search

The blog uses one fixed commit of phrase-search. To move to the latest, push the changes in phrase-search first, and then run this at the top of this repo:

```sh
git submodule update --init --remote phrase-search    # get the latest main
(cd prototype && npm test && npm run build)           # check that the blog still works
git add phrase-search
git commit -m "Update phrase-search"
```

After pulling a commit like that on another computer, run `git submodule update --init` to get the version it names.

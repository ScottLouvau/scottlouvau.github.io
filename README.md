# Relentless Optimizer
This repo contains my Relentless Optimizer blog, hosted at https://relentlessoptimizer.com.

Hosted by [CloudFlare Pages](https://pages.cloudflare.com/).
Written in [Markdown](https://daringfireball.net/projects/markdown/) in [Obsidian](https://obsidian.md/).
Built by [phrase-search](https://github.com/ScottLouvau/phrase-search/tree/main/web-markdown-zip), which also has the search.

**The live site is still the old Hugo build of the `release` branch.** Hugo cannot build `main` any more, so do not push `main` to `release` until the [GitHub Action](.github/workflows/gh-pages.yml) runs the new build.

| | |
| --- | --- |
| [content](content) | Posts, in the folders that the site shows. Their images are in img/ and downloads in files/ |
| [static](static) | Copied to the site as it is, including files that no post uses |
| [blog.json](blog.json) | Name, address and description |
| [footer.html](footer.html) | What goes in the footer |
| phrase-search | A submodule with everything else |

A `style.css` here would win over the shared styles.

## Build

This needs Node 22, and nothing to install.

```sh
git clone --recurse-submodules https://github.com/ScottLouvau/scottlouvau.github.io.git
cd scottlouvau.github.io
npm run build      # dist/
npm run corpus     # only dist/blog.zip, after editing posts
npm run serve      # http://localhost:3966/
npm run addresses  # after a build, check that no address of the live site is gone
```

[web-markdown-zip](https://github.com/ScottLouvau/phrase-search/blob/main/web-markdown-zip/README.md) says how front matter, addresses, folders and links work.

## Update phrase-search

The blog uses one fixed commit of phrase-search. To move to the latest, push the changes in phrase-search first, and then run this here:

```sh
git submodule update --init --remote phrase-search    # get the latest main
npm run build                                         # check that the blog still works
git add phrase-search
git commit -m "Update phrase-search"
```

After pulling a commit like that on another computer, run `git submodule update --init` to get the version it names.

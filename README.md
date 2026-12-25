# Nagaria

A Hebrew web app for a carpenter's workshop. Customers describe a wardrobe by voice, text or buttons, see it in 3D and get a price range. The carpenter approves the final quote.

**Status:** specification and prototype. Not ready for real customers. All prices and sample requests are synthetic.

## Run it

    docker compose up --build --wait

Open http://localhost:8080. It needs an internet connection for Three.js and the font. The other commands are in [CLAUDE.md](CLAUDE.md).

## Documentation

- [Product requirements](docs/PRD.md) (Hebrew)
- [Technical spec](docs/06-technical-spec.md), including third-party licences (Hebrew)
- [Working rules](CLAUDE.md)

## Licence

Code and documents: [MIT](LICENSE). The workshop's name, logo and photos of its work are not covered. Third-party components keep their own licences.

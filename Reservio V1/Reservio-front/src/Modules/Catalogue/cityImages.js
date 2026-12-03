export const cityImages = [
  {
    "id": "paris",
    "city": "Paris",
    "src": "/images/cities/paris.jpg",
    "author": "NonOmnisMoriar",
    "license": "CC BY-SA 3.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/3.0",
    "source": "https://commons.wikimedia.org/wiki/File:Eiffel_tower_from_trocadero.jpg"
  },
  {
    "id": "lyon",
    "city": "Lyon",
    "src": "/images/cities/lyon.jpg",
    "author": "Philippe Alès",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Lyon_,_Sa%C3%B4ne,_Palais_de_justice_et_Fourvi%C3%A8res.jpg"
  },
  {
    "id": "marseille",
    "city": "Marseille",
    "src": "/images/cities/marseille.jpg",
    "author": "Clément Bardot",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Vieux-Port_de_Marseille,_France.jpg"
  },
  {
    "id": "bordeaux",
    "city": "Bordeaux",
    "src": "/images/cities/bordeaux.jpg",
    "author": "P. Hughes",
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Bordeaux_-_Place_de_la_Bourse_10.jpg"
  },
  {
    "id": "nice",
    "city": "Nice",
    "src": "/images/cities/nice.jpg",
    "author": "Uhooep",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Promenade_des_Anglais_(Nice),_France.jpg"
  },
  {
    "id": "toulouse",
    "city": "Toulouse",
    "src": "/images/cities/toulouse.jpg",
    "author": "Zairon",
    "license": "CC BY-SA 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by-sa/4.0",
    "source": "https://commons.wikimedia.org/wiki/File:Toulouse_Capitole_Ext%C3%A9rieure_Facade_3.jpg"
  }
];
export const cityImage = id => cityImages.find(image => image.id === id);

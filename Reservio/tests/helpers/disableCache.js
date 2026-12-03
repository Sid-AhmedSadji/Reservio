// Les tests métier doivent exercer MongoDB indépendamment du cache local du développeur.
process.env.REDIS_URL = '';

declare const __BUILD__: string;

/** The commit the running page was built from (seven characters), or 'dev' where nothing set it (the dev server, the tests). */
export const BUILD: string = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

import { expect, test } from "@playwright/test";
import { continuar, criarConta, enviarFoto, publicar } from "./apoio";

const filtros = async (page: import("@playwright/test").Page) => {
  const b = page.getByRole("button", { name: /^Filtros/ });
  if (await b.isVisible()) await b.click();
};

test("da home até o resultado por estado, região e cidade", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("main").getByRole("button", { name: "Todo o Brasil" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "Minas Gerais" }).click();
  await expect(modal.getByRole("button", { name: /Região de Juiz de Fora/ })).toContainText("DDD 32");
  await modal.getByRole("button", { name: /Região de Juiz de Fora/ }).click();
  await modal.getByLabel("Buscar cidade").fill("juiz");
  await modal.getByRole("button", { name: "Juiz de Fora", exact: true }).click();
  await expect(modal).toBeHidden();

  await page.getByRole("main").getByRole("combobox", { name: "O que você quer alugar?" }).fill("cadeira");
  await page.getByRole("main").getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(/q=cadeira/);
  await expect(page).toHaveURL(/regiao=mg-32&cidade=3136702/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("em Juiz de Fora, MG");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Cadeiras plásticas brancas");

  // Subir um nível pela trilha amplia a busca e mantém o texto.
  await page.getByRole("navigation", { name: "Localização" }).getByRole("link", { name: "Brasil" }).click();
  await expect(page.getByRole("article").filter({ hasText: "Cadeira de rodas" })).toBeVisible();
});

test("cidade encontrada direto pelo nome, sem acento e sem passar pela região", async ({ page }) => {
  await page.goto("/buscar?uf=sp");
  await filtros(page);
  await page.getByRole("complementary").getByRole("button", { name: "São Paulo" }).click();
  await page.getByRole("dialog").getByLabel("Buscar cidade").fill("sao jose do rio pr");
  await page.getByRole("dialog").getByRole("button", { name: /São José do Rio Preto/ }).click();
  await expect(page).toHaveURL(/regiao=sp-17/);
  await expect(page.getByText("Nenhum anúncio com esses filtros")).toBeVisible();
  await expect(page.getByRole("link", { name: /Buscar em Região de São José/ })).toBeVisible();
});

test("filtros de categoria, atributo, zona e preço", async ({ page }) => {
  await page.goto("/buscar?categoria=veiculos&sub=carros");
  await filtros(page);
  await page.getByRole("group", { name: "Marca" }).getByLabel("Jeep").check();
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.getByRole("group", { name: "Marca" }).getByLabel("Fiat").check();
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.getByRole("group", { name: "Câmbio" }).getByLabel("Automático", { exact: true }).check();
  await expect(page).toHaveURL(/a_cambio=/);
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Jeep Compass");
  // Dois toques seguidos, sem esperar a página: os dois valem.
  await page.getByRole("group", { name: "Marca" }).evaluate(g => g.querySelectorAll<HTMLInputElement>("input:checked").forEach(i => i.click()));
  await expect(page).not.toHaveURL(/a_marca/);
  // Trocar a categoria descarta o filtro de câmbio.
  await page.getByLabel("Categoria", { exact: true }).selectOption("festas");
  await expect(page).not.toHaveURL(/a_|sub=/);

  await page.goto("/buscar?uf=sp&regiao=sp-11&cidade=3550308");
  await filtros(page);
  await page.getByLabel("Zona").selectOption("Zona Norte");
  await expect(page.getByRole("article")).toContainText(["Pula-pula"]);

  await page.goto("/buscar?periodo=mes&ordem=menor");
  await expect(page.getByRole("article").first()).toContainText(/150\/mês/);
  await filtros(page);
  await page.getByLabel("Mínimo").fill("1000");
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(page).toHaveURL(/min=1000/);
  await expect(page.getByRole("article").first()).toContainText(/2\.850\/mês/);
  await page.goBack();
  await expect(page.getByRole("article").first()).toContainText(/150\/mês/);
});

test("mapa do Brasil leva às regiões do estado", async ({ page, isMobile }) => {
  test.skip(isMobile, "no celular a lista de estados substitui o mapa");
  await page.goto("/");
  await page.locator("[data-uf=ba]").click();
  await expect(page.getByRole("heading", { name: "Bahia por região" })).toBeVisible();
  await page.getByRole("link", { name: /Grande Salvador/ }).click();
  await expect(page).toHaveURL(/uf=ba&regiao=ba-71/);
});

test("nenhuma tela pública tem rolagem lateral", async ({ page }) => {
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const url of ["/", "/buscar", "/buscar?q=betoneira", "/anuncio/21", "/entrar"]) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${url} em ${width}px`).toBeLessThanOrEqual(width);
    }
  }
});

test("plural e singular encontram o mesmo anúncio", async ({ page }) => {
  await criarConta(page);
  const marca = `zq${Date.now()}`;
  await publicar(page.request, { title: `Caminhão com varal ${marca}`, description: "Serve para levar móvel, colchão e barril de chope." });
  const total = async (q: string) => (await (await page.request.get(`/api/listings?q=${encodeURIComponent(`${q} ${marca}`)}`)).json()).total;
  for (const q of ["caminhão", "caminhões", "varais", "móveis", "colchões", "barris"]) expect(await total(q), q).toBe(1);
  expect(await total("geladeira")).toBe(0);
});

test("voltar do anúncio mantém a posição da lista e o favorito", async ({ page }) => {
  await criarConta(page);
  await page.goto("/buscar");
  const card = page.getByRole("article").nth(15);
  await card.scrollIntoViewIfNeeded();
  const antes = await page.evaluate(() => scrollY);
  expect(antes).toBeGreaterThan(500);
  const titulo = (await card.getByRole("heading").textContent())!;
  await card.getByRole("link").click();
  await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  const coracao = page.getByRole("button", { name: `Favoritar ${titulo}` });
  await coracao.click();
  await expect(coracao).toHaveAttribute("aria-pressed", "true");
  await expect(coracao).toBeEnabled();
  await page.goBack();
  await expect(coracao).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(antes - 100);
});

test("campo único encontra bairro, cidade, DDD e CEP", async ({ page }) => {
  await page.route("**/api/locations/cep/36010000", r => r.fulfill({ json: { city: { id: 3136702, name: "Juiz de Fora", regionId: "mg-32" }, neighborhood: "Centro" } }));
  const modal = page.getByRole("dialog");
  const abrir = async () => {
    await page.goto("/");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("main").getByRole("button", { name: "Todo o Brasil" }).click();
  };
  await abrir();
  await modal.getByLabel("Buscar lugar").fill("tatuape");
  await modal.getByRole("region", { name: "Bairro" }).getByRole("button", { name: /Tatuapé/ }).click();
  await page.getByRole("main").getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("em Tatuapé, São Paulo, SP");
  await expect(page.getByRole("article")).toContainText(["Plataforma tesoura"]);
  await page.getByRole("navigation", { name: "Localização" }).getByRole("link", { name: "São Paulo", exact: true }).last().click();
  await expect(page).not.toHaveURL(/bairro=/);

  await abrir();
  await modal.getByLabel("Buscar lugar").fill("juiz de f");
  await expect(modal.getByRole("region", { name: "Cidade" })).toContainText("Juiz de Fora, MG");
  await modal.getByLabel("Buscar lugar").fill("54");
  await expect(modal.getByRole("region", { name: "Região" })).toContainText("Regiões de Caxias do Sul e Passo Fundo");
  await modal.getByLabel("Buscar lugar").fill("36010-000");
  await expect(modal.getByRole("region", { name: "Bairro" })).toContainText("Centro");
  await modal.getByRole("region", { name: "Cidade" }).getByRole("button").click();
  await expect(page.getByRole("main").getByRole("button", { name: "Juiz de Fora, MG" })).toBeVisible();
});

test("imóvel: opcionais, valor total e filtro com condomínio", async ({ page }) => {
  await criarConta(page);
  await page.goto("/anunciar");
  await page.getByRole("button", { name: /^Imóveis e espaços/ }).click();
  await page.getByLabel("Título").fill("Kitnet mobiliada no centro");
  await continuar(page);
  await enviarFoto(page);
  await continuar(page);
  await expect(page.getByLabel("Tipo do imóvel")).toHaveValue("Kitnet");
  await page.getByLabel("Área (m²)").fill("28,5");
  await page.getByRole("group", { name: /Detalhes do imóvel/ }).getByLabel("Internet").check();
  await continuar(page);
  await page.getByLabel("Descrição").fill("Kitnet pronta para morar, perto da rodoviária.");
  await page.getByRole("button", { name: "Escolher cidade" }).click();
  await page.getByRole("dialog").getByLabel("Buscar lugar").fill("vilhena");
  await page.getByRole("dialog").getByRole("button", { name: /Vilhena, RO/ }).click();
  await page.getByLabel("Bairro").fill("Centro");
  await continuar(page);
  await page.getByLabel("Por mês", { exact: true }).fill("900,00");
  await page.getByLabel("Condomínio por mês").fill("250,00");
  await page.getByLabel("IPTU por mês").fill("50,00");
  await continuar(page);
  await page.getByRole("button", { name: "Publicar anúncio" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Kitnet mobiliada no centro" })).toBeVisible();
  await expect(page.getByText("Total previsto por mês")).toBeVisible();
  await expect(page.getByRole("region", { name: "Detalhes do imóvel" })).toContainText("Internet");

  const base = "/buscar?categoria=imoveis&sub=casas&cidade=1100304&uf=ro&regiao=ro-69";
  for (const [filtro, n] of [["a_detalhes=Internet", 1], ["a_detalhes=Internet&a_detalhes=Piscina", 0], ["a_area_min=28&a_area_max=29", 1], ["a_area_min=29", 0],
    ["periodo=mes&max=1000", 1], ["periodo=mes&max=1000&taxas=1", 0], ["periodo=mes&max=1200&taxas=1", 1]] as const)
    expect((await (await page.request.get(base.replace("/buscar", "/api/listings") + "&" + filtro)).json()).total, filtro).toBe(n);
  await page.goto(base);
  await filtros(page);
  await page.getByLabel("Somar condomínio e IPTU").check();
  await expect(page).toHaveURL(/taxas=1&periodo=mes/);
  await expect(page.getByRole("article")).toContainText(/1\.200\/mês com condomínio/);
});

test("sugestões ajudam quem não sabe o nome certo ou erra a escrita", async ({ page }) => {
  await page.goto("/");
  const campo = page.getByRole("main").getByRole("combobox", { name: "O que você quer alugar?" }), lista = page.getByRole("listbox", { name: "Sugestões" });
  await campo.click();
  await expect(lista.getByRole("option", { name: /^Carros/ })).toBeVisible();
  await campo.fill("ford");
  await lista.getByRole("option", { name: "Ford em Carros" }).click();
  await expect(page).toHaveURL(/categoria=veiculos&sub=carros&a_marca=Ford/);

  // No topo do site, com erro de escrita e só pelo teclado.
  const topo = page.getByRole("banner").getByRole("combobox");
  await topo.fill("furadera");
  await expect(lista.getByRole("option").first()).toContainText("Furadeira");
  await topo.press("ArrowDown");
  await topo.press("Enter");
  await expect(page).toHaveURL(/sub=eletricas&q=Furadeira/);
  await expect(page).not.toHaveURL(/a_marca/);
  await expect(lista).toBeHidden();

  // Quem ignora as sugestões e não acha nada recebe os caminhos na página.
  await topo.fill("furadera");
  await topo.press("Escape");
  await expect(lista).toBeHidden();
  await topo.press("Enter");
  await expect(page).toHaveURL(/q=furadera/);
  await page.getByRole("main").getByRole("link", { name: "Furadeira" }).click();
  await expect(page).toHaveURL(/q=Furadeira/);
});

test("busca em páginas, do último postado para o mais antigo", async ({ page }) => {
  await criarConta(page, "Dono de Muitos");
  const dono = (await (await page.request.get("/api/auth/me")).json()).user.id;
  const titulos: string[] = [];
  for (let i = 0; i < 26; i++) titulos.unshift((await publicar(page.request)).title);
  await page.goto(`/buscar?dono=${dono}`);
  const lista = page.getByRole("main").getByRole("article").getByRole("heading");
  await expect(lista.first()).toHaveText(titulos[0]!);
  const primeira = await lista.allTextContents();
  expect(primeira).toEqual(titulos.slice(0, primeira.length));
  await page.getByRole("button", { name: "Página 2" }).click();
  await expect(page).toHaveURL(/pagina=2/);
  await expect(lista).toHaveText(titulos.slice(primeira.length, primeira.length * 2));
  await expect(page.getByRole("button", { name: "Página 2" })).toHaveAttribute("aria-current", "page");

  // No perfil, a mesma ordem, carregando aos poucos.
  await page.goto(`/perfil/${dono}`);
  await page.getByRole("button", { name: "Mostrar mais anúncios" }).click();
  await expect(lista).toHaveText(titulos.slice(0, Math.min(titulos.length, primeira.length * 2)));
});

test("categoria que não existe no endereço não esconde os anúncios", async ({ page }) => {
  const total = async (q: string) => (await (await page.request.get(`/api/listings${q}`)).json()).total as number;
  expect(await total("?categoria=festas-e-eventos")).toBeGreaterThan(0);
  await page.goto("/buscar?categoria=festas-e-eventos");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Tudo para alugar");
  await expect(page.getByRole("article").first()).toBeVisible();
});

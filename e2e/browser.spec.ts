import { expect, test, type Page } from '@playwright/test';

const api = 'https://udupi-darshan-be.onrender.com';
const encode = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const token = [
  encode({ alg: 'HS256' }),
  encode({
    sub: 'fixture-admin',
    iss: 'udupi-darshan',
    aud: 'udupi-darshan-api',
    exp: Math.floor(Date.now() / 1000) + 3600,
  }),
  'fixture-signature',
].join('.');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).__cspViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      (window as any).__cspViolations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
    });
  });
});
test.afterEach(async ({ page }) => {
  if (!page.isClosed()) expect(await page.evaluate(() => (window as any).__cspViolations ?? [])).toEqual([]);
});

async function mockApi(page: Page, allowAdmin = true) {
  const calls: string[] = [];
  await page.route(api + '/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type',
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
    };
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(method + ' ' + path);
    if (method === 'POST' && path === '/v1/admin/sign-in') {
      expect(request.postDataJSON()).toEqual({
        userName: 'fixture-admin',
        password: 'fixture-password',
      });
      return route.fulfill({ headers, body: token });
    }
    if (path === '/actuator/info' || path === '/v1/jwt/revoke') {
      expect(request.headers()['authorization']).toBe('Bearer ' + token);
      return route.fulfill({
        headers,
        status: path === '/actuator/info' && !allowAdmin ? 403 : 200,
        body: '{}',
      });
    }
    if (path === '/v1/admin/statistics') {
      expect(request.headers()['authorization']).toBe('Bearer ' + token);
      return route.fulfill({ headers, json: { nature: 36, culture: 18, food: 19, stories: 3, events: 0, ads: 2 } });
    }
    if (method === 'GET') {
      expect(request.headers()['authorization']).toBeUndefined();
      return route.fulfill({ headers, json: [] });
    }
    return route.fulfill({ headers, status: 500 });
  });
  return calls;
}

async function signIn(page: Page) {
  await page.getByLabel('Username').fill('fixture-admin');
  await page.getByLabel('Password', { exact: true }).fill('fixture-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('mobile visitors can navigate to public content and unknown routes land on 404', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/home');
  await expect
    .poll(() =>
      page
        .locator('img[srcset*="a6-480"]')
        .evaluate((img: HTMLImageElement) => img.currentSrc),
    )
    .toContain('/assets/images/a6-480.jpg');
  const museum = page.getByRole('img', { name: "Udupi's cultural heritage" });
  await museum.scrollIntoViewIfNeeded();
  await expect
    .poll(() => museum.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const menu = page.getByRole('dialog', { name: 'Explore Udupi' });
  await menu.getByRole('link', { name: 'Nature', exact: true }).click();
  await expect(page).toHaveURL(/\/nature$/);
  await expect(page.locator('app-navbar app-search')).toHaveCount(0);
  await expect(page).toHaveTitle(/Nature in Udupi/);
  await expect(menu).toBeHidden();
  await page.goto('/missing-route');
  await expect(page).toHaveURL(/\/404$/);
});

test('admin guard, password sign-in and sign-out work in a browser', async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto('/admindashboard');
  await expect(page).toHaveURL(/\/admin(?:\?access=required)?$/);
  await signIn(page);
  await expect(page).toHaveURL(/\/admindashboard$/);
  await expect(
    page.getByRole('heading', { name: 'Admin dashboard' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: /Add Nature/ })).toHaveAttribute(
    'href',
    '/new-entry/nature',
  );
  await page.setViewportSize({ width: 360, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  const revoked = page.waitForResponse(
    (response) => response.url() === api + '/v1/jwt/revoke',
  );
  await page.getByRole('button', { name: 'Sign out' }).click();
  expect((await revoked).ok()).toBe(true);
  await page.goto('/new-entry');
  await expect(page).toHaveURL(/\/admin(?:\?access=required)?$/);
  expect(calls).toContain('GET /actuator/info');
  expect(calls).toContain('DELETE /v1/jwt/revoke');
});

test('a server role denial prevents access even after receiving a token', async ({
  page,
}) => {
  await mockApi(page, false);
  await page.goto('/admin');
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText(
    'does not have administrator access',
  );
  await page.goto('/admindashboard');
  await expect(page).toHaveURL(/\/admin(?:\?access=required)?$/);
});

test('mobile admin sign-in guides the user with a single form', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/admin');
  await expect(
    page.getByRole('heading', { name: 'Admin sign in' }),
  ).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );

  await page.getByLabel('Username').fill('fixture-admin');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('fixture-password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(password).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide password' }).click();
  await expect(password).toHaveAttribute('type', 'password');
  await expect(
    page.getByRole('button', { name: 'Sign in', exact: true }),
  ).toBeEnabled();
  await page.getByRole('link', { name: 'Back to public site' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('navigation').first()).toBeVisible();
});

function multipartRecord(request:import('@playwright/test').Request){
 const body=request.postDataBuffer()!.toString('utf8');
 return {data:JSON.parse(body.match(/name="data"\r\n\r\n([\s\S]*?)\r\n--/)![1]),key:body.match(/name="requestKey"\r\n\r\n([^\r]+)/)![1],body};
}
const adminPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==','base64');
const photoFile=(name='photo.png')=>({name,mimeType:'image/png',buffer:adminPng});
test('admin publishes each content type using uploaded images instead of URLs',async({page})=>{
 await mockApi(page);const requests:{kind:string;data:any}[]=[];
 await page.route(api+'/v1/admin/content/*',route=>{
  expect(route.request().method()).toBe('POST');expect(route.request().headers()['authorization']).toBe('Bearer '+token);
  const parsed=multipartRecord(route.request()),kind=route.request().url().split('/').at(-1)!;requests.push({kind,data:parsed.data});
  expect(parsed.body).toContain('filename="photo.png"');return route.fulfill({json:{id:requests.length,kind}});
 });
 await page.setViewportSize({width:390,height:844});await page.goto('/admin');await signIn(page);
 for(const [label,kind] of [['Nature','nature'],['Culture','culture'],['Food','food'],['Stories','story'],['Ads','ads']]){
  await page.getByRole('link',{name:new RegExp('Add '+label)}).click();const name=kind==='story'?'Story':kind==='ads'?'Ad':label;
  await expect(page.getByRole('heading',{name:'Add '+name,exact:true})).toBeVisible();await expect(page.locator('[formcontrolname="images"],[formcontrolname="imageUrl"]')).toHaveCount(0);
  const publish=page.getByRole('button',{name:'Publish '+name,exact:true});
  if(kind==='nature'){await publish.click();await expect(page.getByRole('alert')).toContainText('required fields');expect(requests).toHaveLength(0);}
  await page.getByLabel(kind==='story'||kind==='ads'?'Title':'Place name',{exact:false}).fill('New '+kind);
  if(['nature','culture','food'].includes(kind)){await page.locator('select[formcontrolname="label"]').selectOption({index:1});await page.getByLabel('Website or map link').fill('https://example.invalid/place');}
  if(kind==='story'){await page.getByLabel('Author name').fill('Editor');await page.getByLabel('Contact email').fill('editor@example.invalid');await page.getByLabel('Story text').fill('A walk through Udupi.');}
  await page.getByLabel(kind==='ads'?'Ad image':'Record photos',{exact:true}).setInputFiles(photoFile());
  await expect(page.getByRole('group',{name:(kind==='ads'?'Ad image':'Record photos')+' gallery',exact:true}).locator('figure')).toHaveCount(1);
  expect(await page.locator('.panel input:visible, .panel select:visible, .panel textarea:visible').evaluateAll(nodes=>nodes.map(node=>{const field=node.getBoundingClientRect(),panel=node.closest('.panel')!.getBoundingClientRect();return {name:node.getAttribute('aria-label')||node.getAttribute('formcontrolname'),left:field.left,right:field.right,panelLeft:panel.left,panelRight:panel.right};}).filter(field=>field.left<field.panelLeft-1||field.right>field.panelRight+1))).toEqual([]);
  if(kind==='nature'){await page.getByText('Related places',{exact:false}).first().click();await page.getByRole('button',{name:'Add a related place'}).click();await page.getByRole('group',{name:'Related place 1',exact:true}).getByLabel('Name').fill('Nearby beach');await page.getByLabel('Related place 1 image',{exact:true}).setInputFiles(photoFile('related.png'));}
  if(kind==='ads')await page.getByLabel('Internal link',{exact:true}).fill('new-local-sponsor');
  await publish.click();await expect(page.getByRole('heading',{name:'Published successfully',exact:true})).toBeVisible();await page.getByRole('link',{name:'Dashboard',exact:true}).click();
 }
 expect(requests.map(r=>r.kind)).toEqual(['nature','culture','food','story','ads']);
 expect(requests[0].data.images[0]).toMatch(/^upload:/);expect(requests[0].data.dontMissThese[0].imageUrl).toMatch(/^upload:/);
 expect(requests[3].data).toMatchObject({submittedBy:'Editor',email:'editor@example.invalid'});expect(requests[4].data.imageUrl).toMatch(/^upload:/);
});

test('mobile Write to us opens the restored form and closes cleanly', async ({
  page,
}) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/story');
  await expect(page.getByRole('status')).toContainText(
    'No stories have been published yet.',
  );
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('[data-bs-toggle="offcanvas"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Write to us' }).click();
  const form = page.getByRole('dialog', { name: 'Tell us your story' });
  await expect(form).toBeVisible();
  await expect(page.locator('.offcanvas-backdrop')).toHaveCount(0);
  await form.getByLabel('Name', {exact:true}).fill('Fixture visitor');
  await form.getByLabel('Email').fill('fixture@example.invalid');
  await form.getByLabel('Your experience').fill('A day in Udupi');
  await form.getByLabel('Story title').fill('A day in Udupi');
  await expect(
    form.getByRole('button', { name: 'Submit story', exact: true }),
  ).toBeInViewport();
  await expect(
    form.getByRole('link', { name: 'Open email draft' }),
  ).toHaveCount(0);
  await form.getByRole('button', { name: 'Close story form' }).click();
  await expect(form).toBeHidden();
  await expect(page).toHaveURL(/\/story$/);
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Write to us' }).click();
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect(
    page.locator('.modal-backdrop, .offcanvas-backdrop'),
  ).toHaveCount(0);
});

test('search loads one compact index on demand and legacy links stay in the same tab', async ({
  page,
  context,
}) => {
  await mockApi(page);
  const destination = {
    id: 42,
    name: 'Preview Lake',
    category: 'Nature',
    label: 'Best Of Nature',
    link: '/preview-lake',
    descr: 'Scenic shore',
    images: [],
    keyPoints: [],
    discover: [],
    impInfo: [],
    dontMissThese: [
      { name: 'Other Lake', description: 'A nearby stop', link: '/other-lake' },
      {
        name: 'Unknown stop',
        description: 'Read about this stop here',
        link: '/missing-stop',
      },
    ],
  };
  const listingReads: string[] = [];
  let indexReads = 0;
  page.on('request', (r) => {
    if (/\/v1\/(nature|food|culture)\/get/.test(r.url()))
      listingReads.push(r.url());
  });
  await page.route(api + '/v1/destination-search', (r) => {
    indexReads++;
    return r.fulfill({
      json: [
        {
          id: 42,
          name: 'Preview Lake',
          category: 'Nature',
          link: '/preview-lake',
          summary: 'Scenic shore',
        },
        { id: 43, name: 'Other Lake', category: 'Nature', link: '/other-lake' },
      ],
    });
  });
  let detailReads = 0;
  await page.route(api + '/v1/nature/42', (r) => {
    detailReads++;
    return r.fulfill({ json: destination });
  });
  await page.route(api + '/v1/nature/43', (r) =>
    r.fulfill({
      json: { ...destination, id: 43, name: 'Other Lake', dontMissThese: [] },
    }),
  );
  await page.goto('/home');
  await expect(
    page.getByRole('searchbox', { name: 'Search destinations' }),
  ).toBeVisible();
  expect(indexReads).toBe(0);
  expect(listingReads).toEqual([]);
  await page
    .getByRole('searchbox', { name: 'Search destinations' })
    .fill('preview');
  const result = page.getByRole('link', { name: /Preview Lake/ });
  await expect(result).toBeVisible();
  await result.click();
  await expect(page).toHaveURL(/\/nature\/preview-lake$/);
  await expect(page.locator('app-navbar app-search')).toHaveCount(0);
  await expect(page.getByText('Scenic shore')).toBeVisible();
  await expect(page.getByText('Hand-picked to go with Preview Lake.', { exact: true })).toBeVisible();
  await expect(page.getByText('Keep exploring', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Been to Preview Lake?' })).toBeVisible();
  const share = page.getByRole('button', { name: 'Share your story' });
  await share.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  expect(indexReads).toBe(1);
  expect(detailReads).toBe(1);
  expect(listingReads).toEqual([]);
  await expect(page.getByRole('link', { name: 'View details' })).toHaveCount(1);
  await page.getByRole('link', { name: 'View details' }).click();
  await expect(page).toHaveURL(/\/nature\/other-lake$/);
  await expect(page.getByRole('heading', { name: 'Been to Other Lake?' })).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  await page.goto('/details/nature/42');
  await expect(page).toHaveURL(/\/nature\/preview-lake$/);
  await expect(page.getByText('Scenic shore')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Scenic shore')).toBeVisible();
  await page.goto('about:blank');
  const readsBeforeBookmark = indexReads;
  await page.goto('/details/nature/43');
  await expect(page).toHaveURL(/\/nature\/other-lake$/);
  await expect(page.getByRole('heading', { name: 'Other Lake', exact: true })).toBeVisible();
  expect(indexReads).toBe(readsBeforeBookmark + 1);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/admin\?access=required$/);
  await expect(
    page.getByText('Sign in as an administrator to open this page.'),
  ).toBeVisible();
});

test('culture, food and stories use shareable names and preserve legacy bookmarks', async ({ page }) => {
  await mockApi(page);
  const temple = { id: 51, name: 'Heritage Temple', category: 'Culture', images: [], dontMissThese: [] };
  const cafes = [
    { id: 61, name: 'Coastal Cafe', category: 'Food', images: [], dontMissThese: [], descr: 'The original cafe.' },
    { id: 62, name: 'Coastal Cafe', category: 'Food', images: [], dontMissThese: [], descr: 'The second cafe.' },
  ];
  const story = { id: 71, title: 'A Day by the Sea', submittedBy: 'Visitor', content: 'A coastal memory.', images: [], dontMissThese: [] };
  await page.route(api + '/v1/destination-search', r => r.fulfill({ json: [temple, ...cafes] }));
  await page.route(api + '/v1/culture/getCulture', r => r.fulfill({ json: [temple] }));
  await page.route(api + '/v1/culture/51', r => r.fulfill({ json: temple }));
  await page.route(api + '/v1/food/getFood', r => r.fulfill({ json: cafes }));
  await page.route(api + '/v1/food/62', r => r.fulfill({ json: cafes[1] }));
  await page.route(api + '/v1/blogs/getBlogs', r => r.fulfill({ json: [story] }));
  await page.route(api + '/v1/blogs/getBlogs/71', r => r.fulfill({ json: story }));

  await page.goto('/culture');
  await page.getByRole('link', { name: /Heritage Temple/ }).click();
  await expect(page).toHaveURL(/\/culture\/heritage-temple$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Heritage Temple', level: 1 })).toBeVisible();
  await page.goto('/culture/51?from=bookmark');
  await expect(page).toHaveURL(/\/culture\/heritage-temple\?from=bookmark$/);

  await page.goto('/food');
  await expect(page.locator('a[href="/food/coastal-cafe"]')).toHaveCount(1);
  await page.locator('a[href="/food/coastal-cafe--62"]').click();
  await page.reload();
  await expect(page.getByText('The second cafe.', { exact: true })).toBeVisible();
  await page.goto('/details/food/62');
  await expect(page).toHaveURL(/\/food\/coastal-cafe--62$/);

  await page.goto('/story');
  await page.getByRole('link', { name: /A Day by the Sea/ }).click();
  await expect(page).toHaveURL(/\/story\/a-day-by-the-sea$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'A Day by the Sea', level: 1 })).toBeVisible();
  await page.goto('/story/71');
  await expect(page).toHaveURL(/\/story\/a-day-by-the-sea$/);
});

test('detail pages retry temporary errors and distinguish missing records', async ({ page }) => {
  await mockApi(page);
  const destination = { id: 41, name: 'Forest Trail', category: 'Nature', images: [], dontMissThese: [] };
  const story = { id: 51, title: 'Coastal Story', images: [], dontMissThese: [] };
  let destinationReads = 0;
  let storyReads = 0;
  await page.route(api + '/v1/destination-search', r => r.fulfill({ json: [destination] }));
  await page.route(api + '/v1/nature/41', r => ++destinationReads === 1
    ? r.fulfill({ status: 503, json: {} }) : r.fulfill({ json: destination }));
  await page.route(api + '/v1/nature/42', r => r.fulfill({ status: 404, json: {} }));
  await page.route(api + '/v1/blogs/getBlogs', r => ++storyReads === 1
    ? r.fulfill({ status: 503, json: {} }) : r.fulfill({ json: [story] }));

  await page.goto('/nature/forest-trail');
  await expect(page.getByRole('alert')).toContainText('Unable to load this destination.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: destination.name, exact: true })).toBeVisible();
  await page.goto('/details/nature/42');
  await expect(page.getByRole('alert')).toContainText('Destination not found.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);

  await page.goto('/story/coastal-story');
  await expect(page.getByRole('alert')).toContainText('This story could not load.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: story.title, exact: true })).toBeVisible();
  await page.goto('/story/missing-story');
  await expect(page.getByRole('alert')).toContainText('Story not found.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('search falls back only on demand when the backend has no index yet', async ({
  page,
}) => {
  await mockApi(page);
  let listingReads = 0;
  let indexReads = 0;
  await page.route(api + '/v1/destination-search', (r) => {
    indexReads++;
    return r.fulfill({ status: 401, json: {} });
  });
  for (const category of ['Nature', 'Culture', 'Food']) {
    await page.route(
      api + '/v1/' + category.toLowerCase() + '/get' + category,
      (r) => {
        listingReads++;
        return r.fulfill({
          json:
            category === 'Food'
              ? [{ id: 8, name: 'Market café', category }]
              : [],
        });
      },
    );
  }
  await page.goto('/home');
  await expect(page.locator('app-navbar app-search')).toHaveCount(0);
  const search = page.getByRole('searchbox', { name: 'Search destinations' });
  await expect(search).toBeVisible();
  expect(listingReads).toBe(0);
  await search.fill('market');
  await expect(page.getByRole('link', { name: /Market café/ })).toBeVisible();
  await search.fill('market café');
  await expect(page.getByRole('link', { name: /Market café/ })).toBeVisible();
  expect(indexReads).toBe(1);
  expect(listingReads).toBe(3);
});

test('collections support live search, filters, empty states and photo controls', async ({
  page,
}) => {
  await mockApi(page);
  const photo = '/assets/images/a6-480.jpg';
  const entries = [
    {
      id: 41,
      name: 'Forest walk',
      label: 'Trails',
      location: 'Udupi',
      descr: 'A quiet woodland walk.',
      images: [photo],
    },
    {
      id: 42,
      name: 'Coastal escape',
      label: 'Beaches',
      location: 'Malpe',
      descr: 'An afternoon by the sea.',
      images: [photo],
    },
  ];
  await page.route(api + '/v1/nature/getNature', (route) =>
    route.fulfill({ json: entries }),
  );
  await page.route(api + '/v1/destination-search', (route) =>
    route.fulfill({
      json: entries.map(({ id, name }) => ({ id, name, category: 'Nature' })),
    }),
  );
  await page.route(api + '/v1/nature/42', (route) =>
    route.fulfill({
      json: {
        ...entries[1],
        category: 'nature',
        images: [photo, '/assets/images/c2.jpg'],
        keyPoints: ['Bring water'],
        discover: [],
        impInfo: [],
        howToVisit: {
          byCar: 'Follow the coastal road',
          byPublic: 'Take a local bus',
          byBike: '',
        },
        timings: 'Check locally before visiting',
        dontMissThese: [],
        link: '',
      },
    }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/nature');
  await expect(
    page.getByRole('status', { name: '' }).filter({ hasText: '2 places' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Beaches', exact: true }).click();
  await expect(page.getByRole('link', { name: /Forest walk/ })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Beaches', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page
    .getByRole('searchbox', { name: 'Search nature', exact: true })
    .fill('missing');
  await expect(
    page.getByRole('heading', { name: 'No places match your search.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(
    page.getByRole('searchbox', { name: 'Search nature', exact: true }),
  ).toHaveValue('');
  await page
    .getByRole('searchbox', { name: 'Search nature', exact: true })
    .fill('malpe');
  await page.getByRole('link', { name: /Coastal escape/ }).click();
  await expect(page).toHaveURL(/\/nature\/coastal-escape$/);
  const mainImage = page.locator('.gallery-main');
  await expect(mainImage).toHaveAttribute('src', photo);
  await page.getByRole('button', { name: 'Next photo' }).click();
  await expect(mainImage).toHaveAttribute('src', '/assets/images/c2.jpg');
  await expect(page.getByRole('button', { name: 'Next photo' })).toBeDisabled();
  await page.getByRole('button', { name: 'Show photo 1' }).focus();
  await page.keyboard.press('Enter');
  await expect(mainImage).toHaveAttribute('src', photo);
  await page.getByText('By public transport', { exact: true }).click();
  await expect(
    page.getByText('Take a local bus', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Find on Google Maps' }),
  ).toHaveAttribute('href', /query=Coastal%20escape%20Malpe%20Udupi/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
});

test('redesigned pages fit narrow screens and respect reduced motion', async ({
  page,
}) => {
  await mockApi(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 800 });
  for (const path of ['home', 'culture', 'food', 'story', 'advertisements']) {
    await page.goto('/' + path);
    await expect(page.locator(path==='advertisements'?'main.support-local':'main.ud-page')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(360);
    const animated = page.locator('.ud-enter').first();
    await expect(animated).toHaveCSS('animation-name', 'none');
  }
});

test('collection errors can be retried and larger collections reveal more cards', async ({
  page,
}) => {
  await mockApi(page);
  let attempts = 0;
  await page.route(api + '/v1/food/getFood', (route) => {
    if (++attempts === 1) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: Array.from({ length: 13 }, (_, index) => ({
        id: index + 1,
        name: `Local stop ${index + 1}`,
        label: 'Tea & Snacks',
        location: 'Udupi',
        descr: 'A neighbourhood stop.',
        images: [],
      })),
    });
  });
  await page.goto('/food');
  await expect(page.getByRole('alert')).toContainText(
    'We couldn’t load these places.',
  );
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(
    page.getByRole('link', { name: /Explore this place/ }),
  ).toHaveCount(12);
  await page.getByRole('button', { name: 'Show more places' }).click();
  await expect(
    page.getByRole('link', { name: /Explore this place/ }),
  ).toHaveCount(13);
  await expect(
    page.getByRole('button', { name: 'Show more places' }),
  ).toHaveCount(0);
});

test('visitors submit up to three photos and retain their draft when submission fails', async ({
  page,
}) => {
  await mockApi(page);
  const photo = {
    name: 'coast.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4n8AAAAPBAWBAxZYxAAAAAElFTkSuQmCC',
      'base64',
    ),
  };
  const keys: string[] = [];
  let attempts = 0;
  await page.route(api + '/v1/blogs/submissions', async (route) => {
    expect(route.request().headers()['authorization']).toBeUndefined();
    expect(route.request().headers()['content-type']).toContain(
      'multipart/form-data; boundary=',
    );
    const body = route.request().postDataBuffer()!.toString();
    expect(body).toContain('Coastal memories');
    expect(body).toContain('A visitor story to review.');
    expect(body.match(/filename=/g) || []).toHaveLength(3);
    keys.push(body.match(/name="submissionKey"\r\n\r\n([^\r]+)/)![1]);
    if (++attempts === 1)
      return route.fulfill({ status: 503, json: { detail: 'Unavailable' } });
    return route.fulfill({
      status: 201,
      json: { id: 42, message: 'Submitted' },
    });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/home');
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.getByRole('button', { name: 'Write to us' }).click();
  const form = page.getByRole('dialog', { name: 'Tell us your story' });
  await form.getByLabel('Story title').fill('Coastal memories');
  await form.getByLabel('Name', { exact: true }).fill('Visitor');
  await form
    .getByLabel('Email', { exact: true })
    .fill('visitor@example.invalid');
  await form.getByLabel('Your experience').fill('A visitor story to review.');
  const files = form.getByLabel('Photos (optional)', { exact: true });
  await files.setInputFiles([
    photo,
    { ...photo, name: 'temple.png' },
    { ...photo, name: 'lunch.png' },
  ]);
  await expect(form.getByRole('img', { name: /Selected photo/ })).toHaveCount(
    3,
  );
  await files.setInputFiles({ ...photo, name: 'fourth.png' });
  await expect(form.getByRole('alert')).toContainText('up to 3');
  await expect(form.getByRole('img', { name: /Selected photo/ })).toHaveCount(
    3,
  );
  await form.getByRole('button', { name: 'Remove photo 3' }).click();
  await files.setInputFiles({ ...photo, name: 'replacement.png' });
  await form.locator('#story-permission').check();
  await form.getByRole('button', { name: 'Submit story', exact: true }).click();
  await expect(form.getByRole('alert')).toContainText(
    'Your draft is still here',
  );
  await expect(form.getByLabel('Your experience')).toHaveValue(
    'A visitor story to review.',
  );
  await expect(form.getByRole('img', { name: /Selected photo/ })).toHaveCount(
    3,
  );
  await form.getByRole('button', { name: 'Submit story', exact: true }).click();
  await expect(form.getByRole('status')).toContainText(
    'submitted for admin review',
  );
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  await form.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(form).toBeHidden();
});

test('admin reviews private submissions and publishes approved stories to the public page', async ({
  page,
}) => {
  await mockApi(page);
  const photo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4n8AAAAPBAWBAxZYxAAAAAElFTkSuQmCC',
    'base64',
  );
  const stories = [
    {
      id: 42,
      title: 'Coastal memories',
      content: 'Full visitor story awaiting approval.',
      submittedBy: 'Visitor',
      email: 'private@example.invalid',
      status: 'Submitted',
      createdAt: '2026-11-04 08:00:00',
      photos: ['/v1/blogs/photos/fixture-photo'],
    },
    {
      id: 43,
      title: 'Another submission',
      content: 'A second visitor contribution.',
      submittedBy: 'Another visitor',
      email: 'another@example.invalid',
      status: 'Submitted',
      createdAt: '2026-11-04 07:00:00',
      photos: [],
    },
  ];
  await page.route(api + '/v1/blogs/admin/**', async (route) => {
    expect(route.request().headers()['authorization']).toBe('Bearer ' + token);
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.includes('/admin/photos/'))
      return route.fulfill({ contentType: 'image/png', body: photo });
    const match = path.match(/\/submissions\/(\d+)(?:\/(publish|reject))?$/);
    if (match) {
      const story = stories.find((s) => s.id === Number(match[1]))!;
      if (match[2]) {
        expect(route.request().method()).toBe('PATCH');
        story.status = match[2] === 'publish' ? 'Published' : 'Rejected';
        return route.fulfill({ json: { id: story.id, status: story.status } });
      }
      return route.fulfill({ json: story });
    }
    const items = stories
      .filter((s) => s.status === url.searchParams.get('status'))
      .map((s) => ({ ...s, excerpt: s.content, photoCount: s.photos.length }));
    return route.fulfill({
      json: {
        items,
        total: items.length,
        page: 0,
        totalPages: items.length ? 1 : 0,
      },
    });
  });
  await page.route(api + '/v1/blogs/getBlogs', (route) =>
    route.fulfill({
      json: stories
        .filter((s) => s.status === 'Published')
        .map(({ email, photos, ...s }) => ({
          ...s,
          images: photos,
          dontMissThese: [],
        })),
    }),
  );
  await page.route(api + '/v1/blogs/getBlogs/42', (route) => {
    const { email, photos, ...s } = stories[0];
    return route.fulfill({ json: { ...s, images: photos, dontMissThese: [] } });
  });
  await page.route(api + '/v1/blogs/photos/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: photo }),
  );
  await page.goto('/story');
  await expect(page.getByRole('status')).toContainText(
    'No stories have been published yet.',
  );
  await page.goto('/admindashboard/stories');
  await expect(page).toHaveURL(/\/admin(?:\?access=required)?$/);
  await signIn(page);
  await page.getByRole('link', { name: 'Review story submissions' }).click();
  await expect(
    page.getByRole('heading', { name: 'Story submissions', exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: /Coastal memories/ }).click();
  const review = page.getByRole('region', { name: 'Story review' });
  await expect(
    review.getByText('Full visitor story awaiting approval.', { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByText('private@example.invalid', { exact: true }),
  ).toBeVisible();
  await expect(
    review.getByRole('img', { name: 'Submitted photo 1', exact: true }),
  ).toBeVisible();
  await review
    .getByRole('button', { name: 'Publish story', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Story published' }),
  ).toContainText('Story published');
  await expect(
    page.getByRole('button', { name: /Coastal memories/ }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: /Another submission/ }).click();
  await review
    .getByRole('button', { name: 'Reject story', exact: true })
    .click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Story rejected' }),
  ).toContainText('Story rejected');
  await page.getByRole('button', { name: 'Rejected', exact: true }).click();
  await expect(
    page.getByRole('button', { name: /Another submission/ }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  await page.getByRole('link', { name: 'View public stories' }).click();
  await expect(
    page.getByRole('link', { name: /Coastal memories/ }),
  ).toBeVisible();
  await expect(
    page.getByText('Another submission', { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText('private@example.invalid', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: /Coastal memories/ }).click();
  await expect(page).toHaveURL(/\/story\/coastal-memories$/);
  await expect(
    page.getByText('Full visitor story awaiting approval.', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('img[src="' + api + '/v1/blogs/photos/fixture-photo"]')
      .first(),
  ).toBeVisible();
});


test('story form validates fields and photos inline before any submission',async({page})=>{
  let submissions=0;
  await mockApi(page);
  await page.route(api+'/v1/blogs/submissions',route=>{submissions++;return route.fulfill({status:201,json:{id:42}});});
  await page.setViewportSize({width:390,height:844});await page.goto('/home');
  await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('button',{name:'Write to us'}).click();
  const form=page.getByRole('dialog',{name:'Tell us your story'});
  const submit=form.getByRole('button',{name:'Submit story',exact:true});
  await submit.click();
  await expect(form.getByLabel('Story title')).toBeFocused();
  for(const id of ['title','name','email','message'])await expect(form.locator('#story-'+id+'-error')).toContainText('Enter your');
  expect(submissions).toBe(0);
  await form.getByLabel('Story title').fill('   ');await form.getByLabel('Name',{exact:true}).fill('Visitor');await form.getByLabel('Email',{exact:true}).fill('visitor@example');await form.getByLabel('Your experience').fill('A walk in Udupi.');
  await submit.click();await expect(form.locator('#story-title-error')).toBeVisible();await expect(form.locator('#story-email-error')).toContainText('valid email');expect(submissions).toBe(0);
  await form.getByLabel('Story title').fill('A day in Udupi');await form.getByLabel('Email',{exact:true}).fill('visitor@example.com');
  const photos=form.getByLabel('Photos (optional)',{exact:true});
  await photos.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('not a photo')});
  await expect(form.locator('#story-photo-error')).toContainText('JPEG or PNG');await submit.click();expect(submissions).toBe(0);
  await photos.setInputFiles({name:'fake.png',mimeType:'image/png',buffer:Buffer.from('not an actual image')});
  await expect(form.locator('#story-photo-error')).toContainText('readable JPEG or PNG');
  await photos.setInputFiles({name:'oversized.png',mimeType:'image/png',buffer:Buffer.alloc(5*1024*1024+1)});
  await expect(form.locator('#story-photo-error')).toContainText('5 MB');expect(submissions).toBe(0);
  await form.getByRole('button',{name:'Continue without photos'}).click();
  await expect(form.locator('#story-photo-error')).toHaveCount(0);await submit.click();
  await expect(form.locator('#permission-help')).toContainText('confirm permission');
  expect(submissions).toBe(0);
  await form.locator('#story-permission').check();await submit.click();
  await expect(form.getByRole('status')).toContainText('submitted for admin review');expect(submissions).toBe(1);
});

test('admin adds photos to a received story, retries safely and publishes the saved gallery',async({page})=>{
  await mockApi(page);

  // Generate a valid image in the browser for the real client-side decoder.
  await page.goto('/admin');
  const encoded=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=4;canvas.height=4;return canvas.toDataURL('image/png').split(',')[1];});
  const photo={name:'admin-coast.png',mimeType:'image/png',buffer:Buffer.from(encoded,'base64')};
  const story={id:84,title:'Received visitor story',content:'A visitor memory for admin review.',submittedBy:'Visitor',email:'private@example.invalid',createdAt:'2026-11-04 09:00:00',status:'Submitted',photos:['/v1/blogs/photos/visitor-photo']};
  let uploads=0;const keys:string[]=[];
  await page.route(api+'/v1/blogs/admin/**',async route=>{
    expect(route.request().headers()['authorization']).toBe('Bearer '+token);
    const path=new URL(route.request().url()).pathname;
    if(path.includes('/admin/photos/'))return route.fulfill({contentType:'image/png',body:photo.buffer});
    if(path.endsWith('/submissions/84/photos')){
      expect(route.request().method()).toBe('POST');
      const body=route.request().postDataBuffer()!.toString();expect(body.match(/filename=/g)||[]).toHaveLength(2);
      keys.push(body.match(/name="uploadKey"\r\n\r\n([^\r]+)/)![1]);
      if(++uploads===1)return route.fulfill({status:503,json:{detail:'Unavailable'}});
      story.photos.push('/v1/blogs/photos/admin-photo-1','/v1/blogs/photos/admin-photo-2');return route.fulfill({json:story});
    }
    if(path.endsWith('/submissions/84/publish')){story.status='Published';return route.fulfill({json:{id:84,status:'Published'}});}
    if(path.endsWith('/submissions/84'))return route.fulfill({json:story});
    return route.fulfill({json:{items:story.status==='Submitted'?[{...story,excerpt:story.content,photoCount:story.photos.length}]:[],total:story.status==='Submitted'?1:0,page:0,totalPages:1}});
  });
  await page.route(api+'/v1/blogs/getBlogs/84',route=>{const {email,photos,...publicStory}=story;return route.fulfill({json:{...publicStory,images:photos,dontMissThese:[]}});});
  await page.route(api+'/v1/blogs/photos/**',route=>route.fulfill({contentType:'image/png',body:photo.buffer}));
  await signIn(page);await page.getByRole('link',{name:'Review story submissions'}).click();
  await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:/Received visitor story/}).click();
  const review=page.getByRole('region',{name:'Story review'});const input=review.getByLabel('Add photos (optional)',{exact:true});
  await input.setInputFiles([photo,{...photo,name:'second.png'},{...photo,name:'third.png'}]);
  await expect(review.locator('#admin-photo-error')).toContainText('up to 3');expect(uploads).toBe(0);
  await input.setInputFiles([photo,{...photo,name:'second.png'}]);
  await expect(review.getByRole('img',{name:/New photo/})).toHaveCount(2);
  await expect(review.getByRole('button',{name:'Publish story',exact:true})).toBeDisabled();
  await review.getByRole('button',{name:'Remove new photo 2'}).click();
  await input.setInputFiles({...photo,name:'replacement.png'});
  await review.getByRole('button',{name:'Save photos',exact:true}).click();
  await expect(review.getByRole('alert')).toContainText('Your selection is still here');
  await expect(review.getByRole('img',{name:/New photo/})).toHaveCount(2);
  await review.getByRole('button',{name:'Save photos',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Photos saved'})).toBeVisible();
  await expect(review.getByRole('img',{name:/Submitted photo/})).toHaveCount(3);
  await expect(review.getByRole('img',{name:/New photo/})).toHaveCount(0);
  expect(keys).toHaveLength(2);expect(keys[0]).toBe(keys[1]);
  await expect(review.getByText('This story has reached the three-photo limit.')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
  await review.getByRole('button',{name:'Publish story',exact:true}).click();
  await review.getByRole('link',{name:'View published story'}).click();
  await expect(page).toHaveURL(/\/story\/received-visitor-story$/);
  await expect(page.getByRole('button',{name:/Show photo/})).toHaveCount(3);
  await expect(page.getByText('private@example.invalid',{exact:true})).toHaveCount(0);
});

test('visitor motion follows the pointer, tracks scrolling and stops for reduced motion',async({page})=>{
  await mockApi(page);await page.emulateMedia({reducedMotion:'no-preference'});await page.setViewportSize({width:1440,height:900});
  await page.goto('/home');
  const root=page.locator('main[udMotion]');
  await expect(root.locator('.ud-reading-progress')).toHaveCount(1);
  const hero=page.getByRole('link',{name:'Explore nature in Udupi',exact:true});
  await hero.hover();await expect(hero).toHaveClass(/ud-spotlight-active/);
  expect(await hero.evaluate(el=>el.style.getPropertyValue('--ud-pointer-x'))).not.toBe('');
  await page.locator('.home-local').getByRole('link',{name:'Support local'}).scrollIntoViewIfNeeded();
  await expect.poll(()=>root.evaluate(el=>Number(el.style.getPropertyValue('--ud-scroll')))).toBeGreaterThan(.5);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(root.locator('.ud-reading-progress')).toHaveCount(0);
  await expect(hero).not.toHaveClass(/ud-spotlight-active/);
  await expect.poll(()=>root.evaluate(el=>el.getAnimations({subtree:true}).filter(a=>a.playState==='running').length)).toBe(0);
  await expect(page.getByRole('heading',{name:'Many sides. One Udupi.'})).toBeVisible();
  for(const path of ['culture','food','story']){
    await page.goto('/'+path);await expect(page.locator('main[udMotion]')).toBeVisible();await expect(page.locator('.ud-reading-progress')).toHaveCount(0);
  }
  await page.emulateMedia({reducedMotion:'no-preference'});await expect(page.locator('.ud-reading-progress')).toHaveCount(1);
  await page.goto('/home');await expect(page.locator('.ud-reading-progress')).toHaveCount(1);
});

test('newly loaded collection cards reveal without blocking search or keyboard navigation',async({page})=>{
  await mockApi(page);await page.emulateMedia({reducedMotion:'no-preference'});
  let release!:()=>void;const responseReady=new Promise<void>(resolve=>{release=resolve;});
  await page.route(api+'/v1/nature/getNature',async route=>{await responseReady;return route.fulfill({json:[
    {id:41,name:'Coastal walk',label:'Beaches',location:'Udupi',descr:'A coast to explore.',images:[]},
    {id:42,name:'Forest trail',label:'Trails',location:'Udupi',descr:'A trail to discover.',images:[]},
  ]});});
  await page.goto('/nature');await expect(page.getByRole('status').filter({hasText:'Loading places'})).toBeVisible();release();
  const card=page.getByRole('link',{name:/Coastal walk/});
  await expect(card).toBeVisible();
  await expect.poll(()=>card.evaluate(el=>el.getAnimations().filter(a=>a.playState==='running').length)).toBeGreaterThan(0);
  await card.focus();await expect(card).toBeFocused();
  await expect.poll(()=>card.evaluate(el=>el.getAnimations().filter(a=>a.playState==='running').length)).toBe(0);
  await page.getByRole('searchbox',{name:'Search nature',exact:true}).fill('forest');
  await expect(page.getByRole('link',{name:/Forest trail/})).toBeVisible();await expect(card).toHaveCount(0);
  await page.getByRole('searchbox',{name:'Search nature',exact:true}).fill('');
  await expect(card).toBeVisible();await expect(page.getByRole('link',{name:/Forest trail/})).toBeVisible();
});

test('visitor content remains usable without IntersectionObserver support',async({page})=>{
  await page.addInitScript(()=>{Object.defineProperty(window,'IntersectionObserver',{value:undefined,configurable:true});});
  await mockApi(page);await page.goto('/home');
  await expect(page.getByRole('heading',{name:/A little closer/})).toBeVisible();
  await expect(page.getByRole('link',{name:'Explore nature in Udupi',exact:true})).toBeVisible();
  await expect(page.locator('.ud-reading-progress')).toHaveCount(0);
  await page.getByRole('link',{name:'Explore nature in Udupi',exact:true}).click();await expect(page).toHaveURL(/\/nature$/);
  await expect(page.getByRole('heading',{name:'A breath of fresh air.'})).toBeVisible();
});

test('dashboard edit cards open prefilled forms and save all five existing record types',async({page})=>{
 await mockApi(page);const saves:any[]=[];
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type','access-control-allow-methods':'GET,PUT,OPTIONS'};
 const destination=(kind:string)=>({id:41,name:'Existing '+kind,category:kind[0].toUpperCase()+kind.slice(1),label:'Legacy section',location:'Udupi',descr:'Saved description',link:'/old-record',images:['/assets/original.jpg'],keyPoints:['Existing highlight'],discover:[],impInfo:[],dontMissThese:[{name:'Related place',description:'Related content',imageUrl:'',link:'/related'}],howToVisit:{byBike:'Cycle path',byCar:'Road',byPublic:'Bus'},timings:'Morning'});
 for(const kind of ['nature','culture','food']){
  await page.route(api+'/v1/'+kind+'/get'+kind[0].toUpperCase()+kind.slice(1),route=>route.fulfill({headers,json:[destination(kind)]}));
  await page.route(api+'/v1/'+kind+'/41',route=>route.fulfill({headers,json:destination(kind)}));
 }
 const story={id:41,title:'Existing story',content:'A previously published experience.',submittedBy:'Original author',status:'Published',images:['/assets/story.jpg'],dontMissThese:[],link:''};
 await page.route(api+'/v1/blogs/getBlogs',route=>route.fulfill({headers,json:[story]}));
 await page.route(api+'/v1/blogs/admin/content/41',route=>{expect(route.request().headers()['authorization']).toBe('Bearer '+token);return route.fulfill({headers,json:{content:story,email:'author@example.invalid'}});});
 const ad={id:41,title:'Existing ad',imageUrl:'https://example.invalid/ad.jpg',link:'https://example.invalid/shop'};
 await page.route(api+'/v1/ads',route=>route.fulfill({headers,json:[ad]}));await page.route(api+'/v1/ads/41',route=>route.fulfill({headers,json:ad}));
 await page.route(api+'/v1/admin/content/*/41',route=>{
  expect(route.request().method()).toBe('POST');expect(route.request().headers()['authorization']).toBe('Bearer '+token);const body=multipartRecord(route.request()).data;saves.push({path:route.request().url(),body});return route.fulfill({json:{id:41}});
 });
 await page.goto('/admin');await signIn(page);
 for(const [label,kind] of [['Nature','nature'],['Culture','culture'],['Food','food'],['Stories','story'],['Ads','ads']]){
  await page.getByRole('link',{name:new RegExp('Edit '+label)}).click();await expect(page.getByRole('heading',{name:'Edit '+label,exact:true})).toBeVisible();
  const recordName=kind==='story'?'Existing story':kind==='ads'?'Existing ad':'Existing '+kind;
  await page.getByRole('link',{name:'Edit '+recordName,exact:true}).click();
  const title=page.getByLabel(kind==='story'||kind==='ads'?'Title':'Place name');await expect(title).toHaveValue(recordName);await title.fill('Updated '+kind);
  if(kind==='story'){await expect(page.getByLabel('Contact email')).toHaveValue('author@example.invalid');await expect(page.getByLabel('Author name')).toHaveValue('Original author');}
  if(!['story','ads'].includes(kind)){await expect(page.locator('select[formcontrolname="label"]')).toHaveValue('Legacy section');await expect(page.getByRole('group',{name:'Record photos gallery',exact:true}).locator('figure')).toHaveCount(1);}
  await page.getByRole('button',{name:'Save changes',exact:true}).click();await expect(page.getByRole('heading',{name:'Changes saved',exact:true})).toBeVisible();await page.getByRole('link',{name:'Dashboard',exact:true}).click();
 }
 expect(saves).toHaveLength(5);expect(saves[0].body).toMatchObject({name:'Updated nature',keyPoints:['Existing highlight'],images:['/assets/original.jpg'],dontMissThese:[{name:'Related place'}]});expect(saves[3].body).toMatchObject({title:'Updated story',status:'Published',email:'author@example.invalid',images:['/assets/story.jpg']});expect(saves[4].body).toMatchObject({title:'Updated ads',imageUrl:'https://example.invalid/ad.jpg'});
});

test('editors pick related records by section and visitors can click the full card', async ({ page }) => {
  await mockApi(page);
  const source = { id: 41, name: 'Forest Trail', category: 'Nature', label: 'Activities',
    link: '/forest-trail', images: [], dontMissThese: [] };
  const food = { id: 52, name: 'Coastal Cafe', category: 'Food', images: [], dontMissThese: [] };
  const foodLink = { name: food.name, description: 'Local food', link: '/details/food/52', imageUrl: '' };
  const story = { id: 63, title: 'By the Sea', submittedBy: 'Visitor', content: 'A coastal memory.',
    images: [], dontMissThese: [foodLink] };
  const cards = [
    { kind: 'nature', id: 41, title: source.name, href: '/details/nature/41' },
    { kind: 'nature', id: 42, title: 'Nearby Lake', href: '/details/nature/42' },
    { kind: 'culture', id: 43, title: 'Heritage Temple', href: '/details/culture/43' },
    { kind: 'food', id: 52, title: food.name, href: '/details/food/52' },
    { kind: 'story', id: 63, title: story.title, href: '/story/63' },
    { kind: 'ads', id: 64, title: 'Sponsor', href: '/advertisements/64' },
  ].map(card => ({ ...card, summary: 'Explore ' + card.title }));
  let catalogAttempts = 0;
  await page.route(api + '/v1/admin/landing-layout/cards', route => {
    expect(route.request().headers()['authorization']).toBe('Bearer ' + token);
    catalogAttempts++;
    if (catalogAttempts === 1) return route.fulfill({ status: 503, json: {} });
    if (catalogAttempts === 2) return route.fulfill({ json: { cards } });
    return route.fulfill({ json: [null, ...cards, { ...cards[1], id: 99, href: '/story/99' }] });
  });
  let saved = source;
  await page.route(api + '/v1/nature/41', route => route.fulfill({ json: saved }));
  await page.route(api + '/v1/admin/content/nature/41', route => {
    saved = { ...source, ...multipartRecord(route.request()).data };
    return route.fulfill({ json: { id: 41 } });
  });
  await page.route(api + '/v1/destination-search', route => route.fulfill({ json: [source, food] }));
  await page.route(api + '/v1/food/52', route => route.fulfill({ json: food }));
  await page.route(api + '/v1/blogs/getBlogs', route => route.fulfill({ json: [story] }));
  await page.route(api + '/v1/blogs/getBlogs/63', route => route.fulfill({ json: story }));

  await page.goto('/admin');
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Admin dashboard' })).toBeVisible();
  await page.route(api + '/v1/nature/getNature', route => route.fulfill({ json: [source] }));
  await page.getByRole('link', { name: /Edit Nature/ }).click();
  await page.getByRole('link', { name: 'Edit Forest Trail', exact: true }).click();
  await expect(page.getByLabel('Place name')).toHaveValue(source.name);
  await page.locator('summary').filter({ hasText: 'Related places' }).click();
  const section = page.getByRole('combobox', { name: 'Related place section' });
  const item = page.getByRole('combobox', { name: 'Related place item' });
  await expect(section.locator('option')).toHaveText(['Choose a section', 'Nature', 'Culture', 'Food', 'Stories']);
  await expect(item).toBeDisabled();
  await section.selectOption('nature');
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(page.getByRole('alert')).toContainText('The related items could not load.');
    await expect(item).toBeDisabled();
    await page.getByRole('button', { name: 'Try again' }).click();
  }
  await expect(item.locator('option')).toHaveText(['Choose an item', 'Nearby Lake']);
  for (const [value, title] of [['nature', 'Nearby Lake'], ['culture', 'Heritage Temple'], ['food', food.name], ['story', story.title]]) {
    await section.selectOption(value);
    await expect(item.locator('option')).toHaveText(['Choose an item', title]);
    await item.selectOption({ label: title });
    await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
    await expect(item).toBeDisabled();
  }
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Changes saved' })).toBeVisible();
  expect(saved.dontMissThese).toEqual(cards.slice(1, 5).map(card => ({
    name: card.title, description: card.summary, link: card.href, imageUrl: '',
  })));

  await page.goto('/nature/forest-trail');
  const storyCard = page.locator('.ud-related-card').filter({ hasText: story.title });
  await storyCard.getByRole('heading', { name: story.title }).click({ force: true });
  await expect(page).toHaveURL(/\/story\/by-the-sea$/);
  const foodCard = page.locator('.ud-related-card').filter({ hasText: food.name });
  await foodCard.getByRole('heading', { name: food.name }).click({ force: true });
  await expect(page).toHaveURL(/\/food\/coastal-cafe$/);
  await expect(page.getByRole('heading', { level: 1, name: food.name })).toBeVisible();
});

test('visitors browse upcoming and past events without changing the home page',async({page})=>{
 await mockApi(page);const events=[{id:1,details:{article:{name:'Coastal music',location:'Malpe',descr:'Music by the sea.',images:['assets/images/a6.jpg'],link:'https://example.invalid/event'},startsOn:'2099-12-10',endsOn:'2099-12-10'}},{id:2,details:{article:{name:'Heritage gathering'},startsOn:'2020-01-01',endsOn:'2020-01-02'}}];
 await page.route(api+'/v1/events',route=>route.fulfill({json:events}));await page.route(api+'/v1/events/1',route=>route.fulfill({json:events[0]}));
 await page.setViewportSize({width:390,height:844});await page.goto('/home');await expect(page.locator('.home-editorial')).toHaveCount(0);await page.getByRole('button',{name:'Open navigation'}).click();await page.getByRole('dialog',{name:'Explore Udupi'}).getByRole('link',{name:'Events',exact:true}).click();
 const upcoming=page.locator('section').filter({has:page.getByRole('heading',{name:'Upcoming & announced',exact:true})});const past=page.locator('section').filter({has:page.getByRole('heading',{name:'Past events',exact:true})});await expect(upcoming).toContainText('Coastal music');await expect(upcoming).not.toContainText('Heritage gathering');await expect(past).toContainText('Heritage gathering');await upcoming.getByRole('link').click();await expect(page.getByRole('heading',{name:'Coastal music',exact:true})).toBeVisible();await expect(page.getByText('Music by the sea.')).toBeVisible();await expect(page.getByRole('link',{name:'Event website ↗'})).toHaveAttribute('href','https://example.invalid/event');await expect(page.locator('body')).toHaveJSProperty('scrollWidth',390);
});

test('admin saves five event photos atomically and retries an uncertain response safely',async({page})=>{
 await mockApi(page);let attempts=0;const keys:string[]=[];const payloads:any[]=[];
 await page.route(api+'/v1/admin/content/events',route=>{
  expect(route.request().headers()['authorization']).toBe('Bearer '+token);attempts++;const parsed=multipartRecord(route.request());keys.push(parsed.key);payloads.push(parsed.data);expect((parsed.body.match(/filename="photo/g)||[]).length).toBe(5);return route.fulfill({status:attempts===1?503:200,json:{id:81,kind:'events'}});
 });
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Add Events/}).click();await page.getByLabel('Title').fill('Music in Udupi');await page.getByLabel('Location', {exact:false}).fill('Ajjarkad Stadium, Udupi');await page.getByLabel('Taluk').selectOption('Udupi');await page.getByLabel('Start date').fill('2099-11-10');await page.getByLabel('End date').fill('2099-11-11');
 const photos=page.getByLabel('Record photos',{exact:true});await photos.setInputFiles(Array.from({length:6},(_,i)=>photoFile('photo'+i+'.png')));await expect(page.getByRole('alert')).toContainText('up to 5');expect(attempts).toBe(0);
 await photos.setInputFiles(Array.from({length:5},(_,i)=>photoFile('photo'+i+'.png')));await page.getByRole('button',{name:'Publish Event',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Saving could not be confirmed');await expect(page.getByLabel('Title')).toBeDisabled();
 await page.getByRole('button',{name:'Publish Event',exact:true}).click();await expect(page.getByRole('heading',{name:'Published successfully'})).toBeVisible();expect(attempts).toBe(2);expect(keys[0]).toBe(keys[1]);expect(payloads[0]).toEqual(payloads[1]);expect(payloads[0].article.images).toHaveLength(5);
});

test('animated loading page clears after success and failure and respects reduced motion',async({page})=>{
 await mockApi(page);let release!:()=>void;const pending=new Promise<void>(resolve=>release=resolve);
 await page.route(api+'/v1/nature/getNature',async route=>{await pending;await route.fulfill({json:[]});});
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/nature');const loader=page.getByRole('status',{name:'Loading content',exact:true});await expect(loader).toBeVisible();await expect(loader.locator('.orbit-one')).toHaveCSS('animation-name','none');release();await expect(loader).toBeHidden();
 let fail!:()=>void;const failed=new Promise<void>(resolve=>fail=resolve);await page.route(api+'/v1/food/getFood',async route=>{await failed;await route.fulfill({status:503,json:{}});});await page.getByRole('link',{name:'Food',exact:true}).first().click();await expect(loader).toBeVisible();await expect(page.getByRole('heading',{name:'Follow your appetite.'})).toBeVisible();await expect(page.getByRole('link',{name:'Udupi Darshan Logo'})).toBeEnabled();fail();await expect(loader).toBeHidden();await expect(page.getByRole('alert')).toBeVisible();
});

test('admin removes and replaces saved images, chooses a main photo and saves the final gallery',async({page})=>{
 await mockApi(page);let saved:any;const original={id:51,name:'Beach record',category:'Nature',label:'Beach List',link:'/beach',images:['assets/images/a6.jpg','assets/images/c2.jpg'],keyPoints:[],discover:[],impInfo:[],dontMissThese:[],howToVisit:null};
 await page.route(api+'/v1/nature/getNature',r=>r.fulfill({json:[original]}));await page.route(api+'/v1/nature/51',r=>r.fulfill({json:original}));await page.route(api+'/v1/admin/content/nature/51',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:51,kind:'nature'}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Edit Nature/}).click();await page.getByRole('link',{name:'Edit Beach record',exact:true}).click();const gallery=page.getByRole('group',{name:'Record photos gallery',exact:true});await expect(gallery.locator('figure')).toHaveCount(2);
 await gallery.getByRole('button',{name:'Remove record photos photo 1',exact:true}).click();await expect(gallery.locator('figure')).toHaveCount(1);await page.getByLabel('Record photos',{exact:true}).setInputFiles(photoFile());await expect(gallery.locator('figure')).toHaveCount(2);await gallery.getByRole('button',{name:'Use record photos photo 2 as main',exact:true}).click();await page.getByRole('button',{name:'Save changes',exact:true}).click();await expect(page.getByRole('heading',{name:'Changes saved'})).toBeVisible();expect(saved.images).toHaveLength(2);expect(saved.images[0]).toMatch(/^upload:/);expect(saved.images[1]).toBe('assets/images/c2.jpg');expect(saved.images).not.toContain('assets/images/a6.jpg');
});

test('removing an advertisement image requires a replacement before saving',async({page})=>{
 await mockApi(page);let saves=0;const ad={id:17,title:'Local ad',imageUrl:'assets/images/c2.jpg',link:''};await page.route(api+'/v1/ads',r=>r.fulfill({json:[ad]}));await page.route(api+'/v1/ads/17',r=>r.fulfill({json:ad}));await page.route(api+'/v1/admin/content/ads/17',r=>{saves++;expect(multipartRecord(r.request()).data.imageUrl).toMatch(/^upload:/);return r.fulfill({json:{id:17}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Edit Ads/}).click();await page.getByRole('link',{name:'Edit Local ad',exact:true}).click();await page.getByRole('button',{name:'Remove ad image photo 1',exact:true}).click();await page.getByRole('button',{name:'Save changes'}).click();await expect(page.getByRole('alert')).toContainText('Choose an image');expect(saves).toBe(0);await page.getByLabel('Ad image',{exact:true}).setInputFiles(photoFile());await page.getByRole('button',{name:'Save changes'}).click();await expect(page.getByRole('heading',{name:'Changes saved'})).toBeVisible();expect(saves).toBe(1);
});


test('dashboard statistics show live totals and retry failures without misleading zeroes', async ({page}) => {
 await mockApi(page);
 let attempts = 0;
 await page.route(api+'/v1/admin/statistics', route => {
  expect(route.request().headers()['authorization']).toBe('Bearer '+token);
  attempts++;
  if (attempts===1) return route.fulfill({status:503,json:{}});
  return route.fulfill({json:{nature:42,culture:18,food:19,stories:3,events:0,ads:2}});
 });
 await page.setViewportSize({width:390,height:844});
 await page.goto('/admin'); await signIn(page);
 const statistics=page.getByRole('region',{name:'Content at a glance'});
 await expect(statistics.getByRole('status')).toContainText('could not load');
 await expect(statistics.locator('.number')).toHaveText(['—','—','—','—','—','—']);
 await statistics.getByRole('button',{name:'Retry counts'}).click();
 await expect(statistics.locator('.number')).toHaveText(['42','18','19','3','0','2']);
 await expect(statistics.getByRole('article',{name:'Stories count'})).toContainText('Published stories');
 await expect(page.getByRole('link',{name:/Add Nature/})).toBeVisible();
 await expect(page.getByRole('link',{name:/Edit Nature/})).toBeVisible();
 expect(await statistics.evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth)).toBe(true);
 await statistics.screenshot({path:test.info().outputPath('statistics-mobile.png')});
 await page.setViewportSize({width:1440,height:1000});
 await statistics.screenshot({path:test.info().outputPath('statistics-desktop.png')});
});


for (const section of ['nature','culture','food','story']) {
 test(`Keep exploring excludes ad photos in ${section} while retaining genuine related photos`, async ({page}) => {
  await mockApi(page);
  const requestedImages:string[]=[];
  page.on('request', request => {if(request.resourceType()==='image') requestedImages.push(request.url());});
  await page.route(api+'/v1/ads',r=>r.fulfill({json:[{id:1,title:'Advertisement',imageUrl:'assets/images/custom-promo.png'}]}));
  const related=[
   {name:'Nearby cafe',description:'Related visitor information',imageUrl:'assets/images/ads2.png',link:''},
   {name:'Another stop',description:'Useful nearby information',imageUrl:'assets/images/custom-promo.png',link:''},
   {name:'Scenic beach',description:'A real destination photo',imageUrl:'assets/images/a6.jpg',link:'/details/nature/63'},
  ];
  const record={id:62,name:'Test destination',title:'Test story',category:section,content:'Story text',submittedBy:'Visitor',descr:'Destination description',images:['assets/images/c2.jpg','assets/images/a6.jpg'],keyPoints:[],discover:[],impInfo:[],dontMissThese:related,howToVisit:null,link:''};
  await page.route(api+(section==='story'?'/v1/blogs/getBlogs/62':`/v1/${section}/62`),r=>r.fulfill({json:record}));
  await page.goto(section==='story'?'/story/62':`/details/${section}/62`);
  const recommendations=page.locator('section.ud-section').filter({has:page.getByRole('heading',{name:section==='story'?'Keep exploring.':'Don’t miss these.',exact:true})});
  await expect(recommendations.getByRole('heading',{name:'Nearby cafe',exact:true})).toBeVisible();
  await expect(recommendations.getByRole('heading',{name:'Another stop',exact:true})).toBeVisible();
  const photo=recommendations.getByRole('img',{name:'Scenic beach',exact:true});
  await expect(photo).toHaveAttribute('src','assets/images/a6.jpg');
  await expect(recommendations.getByRole('img')).toHaveCount(1);
  await expect(recommendations.getByText('Related visitor information',{exact:true})).toBeVisible();
  await expect(recommendations.getByRole('link',{name:'View details'})).toHaveAttribute('href','/details/nature/63');
  await expect(page.getByRole('heading',{level:1,name:section==='story'?'Test story':'Test destination',exact:true})).toHaveCount(1);
  await expect(page.getByText(section==='story'?'Story text':'Destination description',{exact:true})).toBeVisible();
  const mainPhoto=page.locator(section==='story'?'.story-cover':'.gallery-main');
  await expect(mainPhoto).toHaveAttribute('src','assets/images/c2.jpg');
  await page.getByRole('button',{name:section==='story'?'Show photo 2':'Next photo',exact:true}).click();
  await expect(mainPhoto).toHaveAttribute('src','assets/images/a6.jpg');

  expect(requestedImages.some(url=>url.includes('ads2.png')||url.includes('custom-promo.png'))).toBe(false);
 });
}

test('advertisement photos remain visible on the dedicated advertisements page', async ({page}) => {
 await mockApi(page);
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[{id:1,title:'Local business advertisement',imageUrl:'assets/images/ads2.png'}]}));
 await page.goto('/advertisements');
 const ad=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Local business advertisement'})});
 await expect(ad.locator('img')).toHaveAttribute('src','assets/images/ads2.png');
 await expect(ad.locator('img')).toBeVisible();
});

for(const [kind,path] of [['nature','/nature/getNature'],['culture','/culture/getCulture'],['food','/food/getFood'],['story','/blogs/getBlogs']]){
 test(`admin confirms ${kind} deletion, can cancel, and can retry a failure`,async({page})=>{
  await mockApi(page);let attempts=0;
  await page.route(api+'/v1'+path,r=>r.fulfill({json:[{id:91,name:'Record to delete',title:'Record to delete'}]}));
  const endpoint=kind==='story'?'/blogs/deleteBlogs/91':`/${kind}/delete${kind[0].toUpperCase()+kind.slice(1)}/91`;
  await page.route(api+'/v1'+endpoint,r=>{expect(r.request().method()).toBe('DELETE');expect(r.request().headers()['authorization']).toBe('Bearer '+token);attempts++;return r.fulfill({status:attempts===1?503:204});});
  await page.goto('/admin');await signIn(page);
  await page.getByRole('link',{name:new RegExp('Edit '+(kind==='story'?'Stories':kind[0].toUpperCase()+kind.slice(1)))}).click();
  await page.getByRole('button',{name:'Delete Record to delete',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Delete record',exact:true});
  await expect(dialog).toContainText('cannot be undone');await dialog.getByRole('button',{name:'Keep record'}).click();expect(attempts).toBe(0);
  await page.getByRole('button',{name:'Delete Record to delete',exact:true}).click();await dialog.getByRole('button',{name:'Delete permanently'}).click();
  await expect(dialog.getByRole('alert')).toContainText('could not be confirmed');
  await dialog.getByRole('button',{name:'Delete permanently'}).click();await expect(dialog).not.toBeVisible();
  await expect(page.getByRole('heading',{name:'No records yet'})).toBeVisible();expect(attempts).toBe(2);
 });
}

test('trending fire badge appears only on selected current events and their details',async({page})=>{
 await mockApi(page);
 const event=(id:number,name:string,date:string,featured:boolean)=>({id,details:{article:{name,location:'Udupi',images:[]},startsOn:date,endsOn:date,featured}});
 const current=event(71,'Trending gathering','2999-12-01',true);
 await page.route(api+'/v1/events',r=>r.fulfill({json:[current,event(72,'Regular gathering','2999-12-02',false),event(73,'Old gathering','2000-01-01',true)]}));
 await page.route(api+'/v1/events/71',r=>r.fulfill({json:current}));
 await page.goto('/events');await expect(page.locator('.trending-badge')).toHaveCount(1);
 await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Trending gathering',exact:true})}).click();
 await expect(page.locator('.trending-badge')).toHaveText('Trending');await expect(page.locator('.trending-badge .bi-fire')).toHaveCount(1);
});

test('admin can mark an event as trending when publishing',async({page})=>{
 await mockApi(page);let saved:any;
 await page.route(api+'/v1/admin/content/events',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:75,kind:'events'}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Add Events/}).click();
 await page.getByLabel('Title',{exact:false}).fill('New gathering');await page.getByLabel('Location',{exact:false}).fill('Community hall, Kapu');await page.getByLabel('Taluk').selectOption('Kapu');await page.getByRole('checkbox',{name:/Mark as trending/}).check();
 await page.getByRole('button',{name:'Publish Event',exact:true}).click();await expect(page.getByRole('heading',{name:'Published successfully'})).toBeVisible();expect(saved.featured).toBe(true);expect(saved.district).toBe('Udupi');expect(saved.taluk).toBe('Kapu');
});

test('a loaded edit form offers confirmed deletion and returns to its record list',async({page})=>{
 await mockApi(page);let removed=false;
 const record={id:92,name:'Editable place',category:'Nature',label:'Beach List',link:'/place',images:[],dontMissThese:[],keyPoints:[],discover:[],impInfo:[]};
 await page.route(api+'/v1/nature/getNature',r=>r.fulfill({json:removed?[]:[record]}));
 await page.route(api+'/v1/nature/92',r=>r.fulfill({json:record}));
 await page.route(api+'/v1/nature/deleteNature/92',r=>{removed=true;return r.fulfill({status:204});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Edit Nature/}).click();await page.getByRole('link',{name:'Edit Editable place',exact:true}).click();
 await expect(page.getByLabel('Place name')).toHaveValue('Editable place');await page.getByRole('button',{name:'Delete Editable place',exact:true}).click();
 await page.getByRole('dialog',{name:'Delete record',exact:true}).getByRole('button',{name:'Delete permanently'}).click();
 await expect(page).toHaveURL(/\/admindashboard\/content\/nature$/);await expect(page.getByRole('heading',{name:'No records yet'})).toBeVisible();
});


test('admin offers the current Nature and Culture categories and preserves legacy labels', async ({page}) => {
 await mockApi(page);
 await page.goto('/admin');await signIn(page);
 await expect(page.getByRole('heading',{name:'Admin dashboard',exact:true})).toBeVisible();
 await page.getByRole('link',{name:/Add Nature/}).click();
 await expect(page.locator('select[formcontrolname="label"]')).toHaveCount(1);
 await expect(page.locator('select[formcontrolname="label"]').locator('option')).toHaveText(['Choose a section','Parks','Hills','Lakes','Rivers','Beaches','Waterfalls','Wildlife','Activities','Islands']);
 await page.getByRole('link',{name:'Dashboard',exact:true}).click();
 await page.getByRole('link',{name:/Add Culture/}).click();
 await expect(page.locator('select[formcontrolname="label"]').locator('option')).toHaveText(['Choose a section','Temples','Mosques','Churches','Religious Architecture','Native Art','Historical Places','Traditions','Festivals']);
 await page.route(api+'/v1/culture/98',r=>r.fulfill({json:{id:98,name:'Existing temple',label:'Mathas',link:'/temple',images:[]}}));
 await page.getByRole('link',{name:'Dashboard',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Admin dashboard',exact:true})).toBeVisible();
 await page.route(api+'/v1/culture/getCulture',r=>r.fulfill({json:[{id:98,name:'Existing temple',label:'Mathas'}]}));
 await page.getByRole('link',{name:/Edit Culture/}).click();
 await page.getByRole('link',{name:'Edit Existing temple',exact:true}).click();
 await expect(page.locator('select[formcontrolname="label"]')).toHaveValue('Mathas');
 await expect(page.locator('select[formcontrolname="label"]').getByRole('option',{name:'Temples',exact:true})).toHaveCount(1);
});

test('admin requires an allowed Udupi taluk and venue before saving an event', async ({page}) => {
 await mockApi(page);let saved:any;let calls=0;
 await page.route(api+'/v1/admin/content/events',r=>{calls++;saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:84,kind:'events'}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Add Events/}).click();
 await page.getByLabel('Title',{exact:false}).fill('Local celebration');
 await page.getByRole('button',{name:'Publish Event',exact:true}).click();expect(calls).toBe(0);
 await expect(page.getByLabel('Taluk').locator('option')).toHaveText(['Choose the venue’s taluk','Udupi','Kapu','Brahmavara','Kundapura','Byndoor','Karkala','Hebri']);
 await page.getByLabel('Taluk').selectOption('Hebri');await page.getByRole('button',{name:'Publish Event',exact:true}).click();expect(calls).toBe(0);
 await page.getByLabel('Location',{exact:false}).fill('Community hall, Hebri');
 await page.getByRole('button',{name:'Publish Event',exact:true}).click();await expect(page.getByRole('heading',{name:'Published successfully'})).toBeVisible();
 expect(saved.district).toBe('Udupi');expect(saved.taluk).toBe('Hebri');expect(saved.article.location).toBe('Community hall, Hebri');
});


test('admin can review and correct an unclassified legacy event through protected inventory', async ({page}) => {
 await mockApi(page);
 const legacy={id:92,details:{article:{name:'Legacy community event',location:'Town hall, Hebri',images:[]}}};
 let reads=0;let saved:any;
 await page.route(api+'/v1/admin/events',r=>{expect(r.request().headers()['authorization']).toMatch(/^Bearer /);reads++;return r.fulfill({json:[legacy]});});
 await page.route(api+'/v1/admin/events/92',r=>{expect(r.request().headers()['authorization']).toMatch(/^Bearer /);reads++;return r.fulfill({json:legacy});});
 await page.route(api+'/v1/admin/content/events/92',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:92,kind:'events'}});});
 await page.goto('/admin');await signIn(page);
 await page.getByRole('link',{name:/Edit Events/}).click();
 await page.getByRole('link',{name:'Edit Legacy community event',exact:true}).click();
 await expect(page.getByLabel('Taluk')).toHaveValue('');
 await page.getByLabel('Taluk').selectOption('Hebri');
 await page.getByRole('button',{name:'Save changes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Changes saved'})).toBeVisible();
 expect(reads).toBe(2);expect(saved.district).toBe('Udupi');expect(saved.taluk).toBe('Hebri');
});


test('mobile navigation releases its backdrop when switching to desktop', async ({page}) => {
 await mockApi(page);await page.setViewportSize({width:390,height:844});await page.goto('/home');
 await page.getByRole('button',{name:'Open navigation'}).click();
 await expect(page.locator('.offcanvas-backdrop')).toBeVisible();
 await page.setViewportSize({width:1280,height:900});
 await expect(page.locator('.offcanvas-backdrop')).toHaveCount(0);
 await page.locator('app-navbar .navbar-collapse').getByRole('link',{name:'Nature',exact:true}).click();
 await expect(page).toHaveURL(/\/nature$/);
});


test('failed page download offers recovery and reaches the intended page', async ({page}) => {
 await mockApi(page);await page.goto('/home');
 await expect(page.locator('app-navbar')).toBeVisible();
 await page.route('**/chunk-*.js',route=>route.abort('failed'));
 await page.locator('app-navbar .navbar-collapse').getByRole('link',{name:'Culture',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Unable to open this page');
 await expect(page.locator('#loading-animation')).toBeHidden();
 await page.unroute('**/chunk-*.js');
 await page.getByRole('button',{name:'Reload page',exact:true}).click();
 await expect(page).toHaveURL(/\/culture$/);
 await expect(page.getByRole('heading',{name:'Traditions worth discovering.',exact:true})).toBeVisible();
});


test('a stalled content request does not block navigation to another section', async ({page}) => {
 await mockApi(page);
 let release!:()=>void;const stalled=new Promise<void>(resolve=>release=resolve);
 await page.route(api+'/v1/nature/getNature',async route=>{await stalled;try{await route.fulfill({json:[]});}catch{}});
 try {
  await page.goto('/nature');
  await expect(page.locator('app-explore-collection [role="status"]')).toBeVisible();
  await page.locator('app-navbar .navbar-collapse').getByRole('link',{name:'Culture',exact:true}).click();
  await expect(page).toHaveURL(/\/culture$/);
  await expect(page.getByRole('heading',{name:'Traditions worth discovering.',exact:true})).toBeVisible();
  await expect(page.locator('#loading-animation')).toBeHidden();
 } finally { release(); }
});


async function mockHomepage(page:Page,extraSponsors=0){
 await mockApi(page);
 const cards=['nature','culture','food','story','events','ads'].map((kind,i)=>({kind,id:i+1,title:['Beach spotlight','Heritage temple','Local lunch','Coastal memory','Community festival','Local sponsor'][i],summary:'A carefully chosen local experience.',images:['assets/images/a6.jpg','assets/images/c2.jpg'],image:'assets/images/a6.jpg',href:kind==='ads'?'/advertisements':kind==='story'?'/story/'+(i+1):kind==='events'?'/events/'+(i+1):'/details/'+kind+'/'+(i+1)}));
 for(let i=0;i<extraSponsors;i++)cards.push({kind:'ads',id:100+i,title:'Sponsor '+(i+2),summary:'Advertisement',images:['assets/images/ads2.png'],image:'assets/images/ads2.png',href:'/advertisements/'+(100+i)});
 let state={version:0,published:false,draft:{title:'Owner’s Udupi',intro:'Handpicked places and stories.',sectionTitle:'Our favourites',hero:null as any,features:[] as any[],sponsors:[] as any[]}};
 let published:any=null;let saves=0;
 const view=()=>published?{configured:true,...published,hero:resolve(published.hero),features:published.features.map(resolve),sponsors:published.sponsors.map(resolve)}:{configured:false};
 const resolve=(r:any)=>{if(!r)return null;const c=cards.find(c=>c.kind===r.kind&&c.id===r.id)!;return {...c,image:c.images[r.imageIndex]};};
 await page.route(api+'/v1/admin/landing-layout**',route=>{
  expect(route.request().headers()['authorization']).toBe('Bearer '+token);
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/cards'))return route.fulfill({json:cards});
  if(route.request().method()==='GET')return route.fulfill({json:state});
  const body=route.request().postDataJSON();
  if(body.version!==state.version)return route.fulfill({status:409,json:{detail:'Conflict'}});
  if(path.endsWith('/draft')){state={...state,draft:body.layout,version:state.version+1};saves++;}
  if(path.endsWith('/publish')){published=structuredClone(state.draft);state={...state,published:true,version:state.version+1};}
  return route.fulfill({json:state});
 });
 await page.route(api+'/v1/landing-layout',route=>{expect(route.request().headers()['authorization']).toBeUndefined();return route.fulfill({json:view()});});
 return {get state(){return state;},get saves(){return saves;}};
}

test('admin arranges cards and photos in a saved homepage draft, then publishes the same layout',async({page},testInfo)=>{
 const home=await mockHomepage(page);
 await page.goto('/admin');await signIn(page);
 await page.getByRole('link',{name:'Customize homepage',exact:false}).click();
 await expect(page.getByRole('heading',{name:'Design your homepage'})).toBeVisible();
 const library=page.getByRole('complementary',{name:'Card library'});
 await expect(library.locator('.library-card')).toHaveCount(6);
 const pick=(name:string)=>library.locator('.library-card').filter({has:page.getByRole('heading',{name,exact:true})});
 await pick('Beach spotlight').getByRole('button',{name:'Set as spotlight'}).click();
 await pick('Local lunch').getByRole('button',{name:'Add to featured'}).click();
 await pick('Heritage temple').getByRole('button',{name:'Add to featured'}).click();
 await pick('Coastal memory').getByRole('button',{name:'Add to featured'}).click();
 const preview=page.locator('app-homepage-view');
 await preview.getByRole('button',{name:'Move Heritage temple up'}).click();
 await preview.getByLabel('Cover photo for Beach spotlight').selectOption('1');
 await pick('Local sponsor').dragTo(preview.locator('.sponsors .drop-slot'));
 await expect(preview.locator('.home-section').filter({has:page.getByRole('heading',{name:'Our favourites',exact:true})}).locator('h3')).toHaveText(['Heritage temple','Local lunch','Coastal memory']);
 await page.getByLabel('Headline',{exact:true}).fill('The owner’s guide to Udupi');
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:testInfo.outputPath('homepage-editor-preview.png'),fullPage:true});
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Draft saved');expect(home.state.published).toBe(false);
 await page.reload();
 await expect(page.getByRole('heading',{name:'Admin sign in',exact:true})).toBeVisible();
 await signIn(page);await page.getByRole('link',{name:'Customize homepage',exact:false}).click();
 await expect(page.getByLabel('Headline',{exact:true})).toHaveValue('The owner’s guide to Udupi');
 await expect(preview.getByLabel('Cover photo for Beach spotlight')).toHaveValue('1');
 const featureCards=preview.locator('.home-section').filter({has:page.getByRole('heading',{name:'Our favourites',exact:true})}).locator('.home-card');
 await featureCards.nth(2).dragTo(featureCards.nth(0));
 await expect(featureCards.locator('h3')).toHaveText(['Coastal memory','Heritage temple','Local lunch']);
 await page.getByRole('button',{name:'Publish homepage',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('Homepage published');expect(home.state.published).toBe(true);
 await page.goto('/home');
 await expect(page.getByRole('heading',{name:'The owner’s guide to Udupi',exact:true})).toBeVisible();
 await expect(page.locator('.home-section').filter({has:page.getByRole('heading',{name:'Our favourites',exact:true})}).locator('h3')).toHaveText(['Coastal memory','Heritage temple','Local lunch']);
 await expect(page.getByRole('img',{name:'Beach spotlight'})).toHaveAttribute('src','assets/images/c2.jpg');
 await expect(page.getByRole('button',{name:/Remove Beach/})).toHaveCount(0);
 const heritage = {id:2,name:'Heritage temple',category:'Culture',images:[],dontMissThese:[]};
 await page.route(api+'/v1/culture/2', route => route.fulfill({json:heritage}));
 await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Heritage temple',exact:true})}).click();
 await expect(page).toHaveURL(/\/culture\/heritage-temple$/);
});

test('homepage editor rejects misplaced ads, filters the library and works on a phone',async({page})=>{
 await mockHomepage(page);await page.setViewportSize({width:390,height:844});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:'Customize homepage',exact:false}).click();
 const library=page.getByRole('complementary',{name:'Card library'});
 await page.getByLabel('Content type',{exact:true}).selectOption('food');await expect(library.locator('.library-card')).toHaveCount(1);
 await page.getByLabel('Content type',{exact:true}).selectOption('all');
 const ad=library.locator('.library-card').filter({has:page.getByRole('heading',{name:'Local sponsor',exact:true})});
 // Drag/drop placement is validated independently of the library buttons.
 const transfer=await page.evaluateHandle(()=>{const data=new DataTransfer();data.setData('text/plain',JSON.stringify({kind:'ads',id:6}));return data;});
 await page.locator('app-homepage-view .home-section').filter({has:page.getByRole('heading',{name:'Our favourites',exact:true})}).locator('.drop-slot').dispatchEvent('drop',{dataTransfer:transfer});
 await expect(page.getByRole('alert')).toContainText('Place advertisements in the Sponsored section');
 await expect(page.locator('app-homepage-view .home-card')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});


test('homepage conflict preserves local choices and prevents overwriting another editor',async({page})=>{
 await mockHomepage(page);await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:'Customize homepage',exact:false}).click();
 await page.getByLabel('Headline',{exact:true}).fill('Keep my local draft');
 await page.route(api+'/v1/admin/landing-layout/draft',route=>route.fulfill({status:409,json:{detail:'Conflict'}}));
 await page.getByRole('button',{name:'Save draft',exact:true}).click();
 await expect(page.getByRole('alert')).toContainText('Another editor changed this homepage');
 await expect(page.getByLabel('Headline',{exact:true})).toHaveValue('Keep my local draft');
 await expect(page.getByRole('button',{name:'Publish homepage',exact:true})).toBeDisabled();
 page.once('dialog',dialog=>dialog.dismiss());
 await page.getByRole('link',{name:'← Admin dashboard',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Design your homepage'})).toBeVisible();
});


test('a delayed custom homepage never flashes the original layout',async({page})=>{
 await mockApi(page);
 let release!:()=>void;const pending=new Promise<void>(resolve=>release=resolve);
 await page.route(api+'/v1/landing-layout',async route=>{await pending;await route.fulfill({json:{configured:true,title:'Owner-selected homepage',intro:'Local favourites',sectionTitle:'Chosen for you',hero:null,features:[],sponsors:[]}});});
 await page.addInitScript(()=>{(window as any).originalHomepageSeen=false;new MutationObserver(()=>{if(document.querySelector('.home-intro'))(window as any).originalHomepageSeen=true;}).observe(document,{subtree:true,childList:true});});
 await page.goto('/home');
 await expect(page.getByRole('status')).toContainText('Loading your Udupi homepage');
 await expect(page.locator('.home-intro')).toHaveCount(0);
 release();
 await expect(page.getByRole('heading',{name:'Owner-selected homepage',exact:true})).toBeVisible();
 expect(await page.evaluate(()=>(window as any).originalHomepageSeen)).toBe(false);
 await expect(page.locator('.home-skeleton')).toHaveCount(0);
});

test('homepage read failures allow retry without flashing the default layout',async({page})=>{
 await mockApi(page);let attempts=0;
 await page.route(api+'/v1/landing-layout',route=>{attempts++;return attempts===1?route.fulfill({status:503,json:{}}):route.fulfill({json:{configured:false}});});
 await page.goto('/home');await expect(page.getByRole('alert')).toContainText('Unable to load the homepage');
 await expect(page.locator('.home-intro')).toHaveCount(0);
 await page.getByRole('button',{name:'Try again',exact:true}).click();
 await expect(page.locator('.home-intro')).toBeVisible();expect(attempts).toBe(2);
});


for(const width of [1280,390]){
 test('custom homepage includes working destination search at '+width+'px',async({page})=>{
  await mockApi(page);await page.setViewportSize({width,height:900});let searches=0;
  await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Our Udupi',intro:'Handpicked places',sectionTitle:'Favourites',hero:null,features:[],sponsors:[]}}));
  await page.route(api+'/v1/destination-search',r=>{searches++;return r.fulfill({json:[{id:42,name:'Malpe Beach',category:'Nature',summary:'A sandy beach in Udupi'}]});});
  await page.goto('/home');
  const search=page.getByRole('searchbox',{name:'Search destinations',exact:true});
  await expect(search).toBeVisible();expect(searches).toBe(0);
 await search.focus();await expect(search).toBeFocused();
 await expect(page.locator('.home-search .search-input')).toHaveCSS('outline-style','solid');
 await expect(page.locator('.home-search .search-input')).toHaveCSS('outline-width','2px');
 await expect(page.locator('app-homepage-view nav[aria-label="Explore by interest"], app-homepage-view footer.browse')).toHaveCount(0);
  await expect(page.locator('app-navbar app-search')).toHaveCount(0);
  await search.fill('Malpe');await expect(page.getByRole('link',{name:/Malpe Beach/})).toBeVisible();
  await search.press('Enter');await expect(page).toHaveURL(/\/nature\/malpe-beach$/);expect(searches).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
 });
}


test('Choukhat events stay separate, show source details and refresh after 24 hours',async({page})=>{
 await mockApi(page);await page.clock.install({time:new Date('2026-11-07T06:00:00Z')});let reads=0;
 await page.route(api+'/v1/events',r=>r.fulfill({json:[{id:8,details:{article:{name:'Local sports meet'},startsOn:'2099-11-15',endsOn:null}}]}));
 await page.route(api+'/v1/events/choukhat',r=>{reads++;return r.fulfill({json:{sourceUrl:'https://www.choukhat.in/events-in-manipal',updatedAt:'2026-11-07T05:00:00Z',nextRefreshAt:'2026-11-08T05:00:00Z',stale:false,events:[
  {id:'upcoming',title:reads===1?'Candle Painting Workshop':'Updated Candle Painting Workshop',date:'2099-11-08',time:'4:00-6:00 pm',fee:'499/-',description:'Create and paint your own candle.',image:'assets/images/a6.jpg',registrationUrl:'https://forms.gle/example',venue:'Choukhat, Manipal'},
  {id:'past',title:'Past lantern workshop',date:'2001-11-06',time:'6:00-8:00pm',fee:'399/-',description:'A completed workshop.',image:null,registrationUrl:'https://forms.gle/past',venue:'Choukhat, Manipal'}]}});});
 await page.goto('/events');
 const section=page.getByRole('region',{name:'Choukhat events',exact:true});
 await expect(section.getByRole('heading',{name:'Candle Painting Workshop',exact:true})).toBeVisible();
 await expect(section.locator('app-event-badge')).toHaveCount(0);
 await expect(page.locator('img[src*="choukhat-wordmark"]')).toHaveCount(0);
 const heading=section.getByRole('heading',{name:'Choukhat events',exact:true});
 await expect(heading.locator('img')).toHaveCount(1);
 for(const logo of await heading.locator('img').all()){
  await expect(logo).toBeVisible();await expect(logo).toHaveCSS('mix-blend-mode','multiply');
  expect(await logo.evaluate((image:HTMLImageElement)=>image.complete && image.naturalWidth>0)).toBe(true);
  expect(await logo.evaluate(image=>image.getBoundingClientRect().height)).toBeCloseTo(await heading.evaluate(h=>parseFloat(getComputedStyle(h).fontSize)),1);
 }
 const headings=page.locator('main h2');await expect(headings).toHaveText(['Upcoming & announced','Choukhat events','Past events']);

 await expect(page.getByRole('heading',{name:'Local sports meet',exact:true})).toBeVisible();
 await expect(section.getByText('Entry fee: 499/-', {exact:true})).toBeVisible();
 await expect(section.getByRole('link',{name:'Register with Choukhat'})).toHaveAttribute('href','https://forms.gle/example');
 await expect(section.getByRole('link',{name:'Register with Choukhat'})).toHaveCount(1);
 await expect(section.getByRole('heading',{name:'Recent Choukhat events'})).toBeVisible();
 expect(reads).toBe(1);await page.clock.fastForward(24*60*60*1000);
 await expect(section.getByRole('heading',{name:'Updated Candle Painting Workshop',exact:true})).toBeVisible();expect(reads).toBe(2);
 for(const width of [320,390]){await page.setViewportSize({width,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);}
 await page.screenshot({path:'test-results/choukhat-events-mobile.png',fullPage:true});
});

test('an unavailable Choukhat source does not break the other event listings',async({page})=>{
 await mockApi(page);
 await page.route(api+'/v1/events',r=>r.fulfill({json:[{id:8,details:{article:{name:'Local sports meet'},startsOn:'2099-11-15',endsOn:null}}]}));
 let reads=0;
 await page.route(api+'/v1/events/choukhat',r=>{reads++;return reads===1?r.fulfill({status:503,json:{}}):r.fulfill({json:{sourceUrl:'https://www.choukhat.in/events-in-manipal',updatedAt:'2026-11-01T05:00:00Z',nextRefreshAt:'2026-11-02T05:00:00Z',stale:true,events:[{id:'cached',title:'Saved Choukhat listing',date:'2099-11-08',time:'4pm',fee:'Free',description:'Last successful listing',image:null,registrationUrl:null,venue:'Choukhat, Manipal'}]}});});
 await page.goto('/events');const section=page.getByRole('region',{name:'Choukhat events',exact:true});
 await expect(page.getByRole('heading',{name:'Local sports meet',exact:true})).toBeVisible();
 await expect(section.getByRole('status')).toContainText('latest listings could not be checked');
 await section.getByRole('button',{name:'Try again',exact:true}).click();
 await expect(section.getByRole('heading',{name:'Saved Choukhat listing'})).toBeVisible();
 await expect(section.getByText(/Showing the last saved listings/)).toBeVisible();
});


test('support local displays only managed ads and routes to external or internal destinations', async ({page}) => {
 await mockApi(page);
 const ads=[{id:31,title:'Local cafe',imageUrl:'assets/images/a6.jpg',externalLink:'https://example.org/cafe',internalLink:'local-cafe'}, {id:32,title:'Community shop',imageUrl:'assets/images/c2.jpg',externalLink:'',internalLink:'community-shop',description:'Local crafts and gifts. Open daily.'}];
 await page.route(api+'/v1/ads',r=>r.fulfill({json:ads}));
 await page.route(api+'/v1/ads/page/community-shop',r=>r.fulfill({json:ads[1]}));
 await page.goto('/advertisements');
 await expect(page.getByRole('link',{name:'View Local cafe',exact:true}).first()).toHaveAttribute('href','/advertisements/local-cafe');
 await expect(page.locator('main img')).toHaveCount(2);
 await expect(page.getByRole('link',{name:'View Community shop',exact:true}).last()).toHaveAttribute('target','_blank');await page.goto('/advertisements/community-shop');
 await expect(page).toHaveURL(/advertisements\/community-shop$/);
 await expect(page.getByRole('heading',{level:1})).toHaveText('Community shop');
 await expect(page.locator('main .gallery-main img')).toHaveCount(1);
 await expect(page.locator('main .ad-description')).toHaveText('Local crafts and gifts. Open daily.');
 await page.reload();await expect(page.locator('main .ad-description')).toHaveText('Local crafts and gifts. Open daily.');
 await expect(page.locator('main .gallery-main img')).toHaveAttribute('src','assets/images/c2.jpg');
 await page.getByRole('link',{name:'Back to Support local',exact:false}).click();
 await expect(page.locator('main img')).toHaveCount(2);
 await expect(page.locator('footer a[href="https://www.choukhat.in"]')).toHaveText('Choukhat');
});

test('support local does not restore bundled ads when the database is empty or unavailable', async ({page}) => {
 await mockApi(page);
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[]}));
 await page.goto('/advertisements');
 await expect(page.getByText('New local businesses will appear here soon.')).toBeVisible();
 await expect(page.locator('main img')).toHaveCount(0);
 await page.route(api+'/v1/ads',r=>r.fulfill({status:503,json:{}}));
 await page.reload();
 await expect(page.getByRole('alert')).toContainText('could not be loaded');
 await expect(page.locator('main img')).toHaveCount(0);
});


test('advertisement editor offers editable internal page name and persisted details',async({page})=>{
 await mockApi(page);let saved:any;
 await page.route(api+'/v1/admin/content/ads/45',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:45,kind:'ads'}});});
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[{id:45,title:'Editable sponsor'}]}));
 await page.route(api+'/v1/ads/45',r=>r.fulfill({json:{id:45,title:'Editable sponsor',imageUrl:'https://example.org/ad.jpg',externalLink:'https://example.org/shop',internalLink:'editable-sponsor',description:'A neighbourhood business.'}}));
 await page.goto('/admin');await signIn(page);
 await page.getByRole('link',{name:/Edit Ads/}).click();
 await page.getByRole('link',{name:'Edit Editable sponsor',exact:true}).click();
 await expect(page.getByLabel('Website (optional)',{exact:true})).toHaveValue('https://example.org/shop');
 await expect(page.getByLabel('Internal link',{exact:true})).toHaveValue('editable-sponsor');
 await expect(page.getByLabel('Internal link',{exact:true})).toBeEditable();
 await page.getByLabel('Internal link',{exact:true}).fill('Coastal Cafe');
 await expect(page.getByText('Page address: /advertisements/coastal-cafe')).toBeVisible();
 await expect(page.getByLabel('Advertisement details',{exact:false})).toHaveValue('A neighbourhood business.');
 await page.getByLabel('Advertisement details',{exact:false}).fill('Fresh coffee and coastal snacks.');
 await page.getByRole('button',{name:'Save changes',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Changes saved',exact:true})).toBeVisible();
 expect(saved.internalLink).toBe('coastal-cafe');
 expect(saved.description).toBe('Fresh coffee and coastal snacks.');
 expect(saved.externalLink).toBe('https://example.org/shop');

});

test('homepage sponsor cards preserve external websites and internal detail pages',async({page})=>{
 await mockApi(page);
 const card=(id:number,title:string,href:string)=>({kind:'ads',id,title,summary:'Local business',images:['assets/images/a6.jpg'],image:'assets/images/a6.jpg',href});
 await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Discover Udupi',intro:'Local discoveries',sectionTitle:'Featured',hero:null,features:[],sponsors:[card(1,'External sponsor','HTTPS://example.org/shop'),card(2,'Internal sponsor','/advertisements/2')]}}));
 await page.goto('/home');
 const external=page.getByRole('link').filter({has:page.getByRole('heading',{name:'External sponsor',exact:true})});
 await expect(external).toHaveAttribute('href','https://example.org/shop');
 await expect(external).toHaveAttribute('target','_blank');
 await expect(external).toHaveAttribute('rel','noopener noreferrer');
 await expect(page.getByRole('link').filter({has:page.getByRole('heading',{name:'Internal sponsor',exact:true})})).toHaveAttribute('href','/advertisements/2');
});

test('homepage badges and detail dates agree in IST, with badges only on the landing page',async({page})=>{
 await mockApi(page);await page.clock.install({time:new Date('2026-11-08T20:00:00Z')});
 const card={kind:'events',id:77,title:'Community festival',summary:'A local gathering.',images:[],image:null,href:'/events/77',eventDate:'2026-11-09',eventEndDate:'2026-11-10'};
 await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Discover Udupi',intro:'Local discoveries',sectionTitle:'Featured',hero:card,features:[],sponsors:[]}}));
 await page.route(api+'/v1/events/77',r=>r.fulfill({json:{id:77,details:{article:{name:'Community festival',location:'Udupi'},startsOn:'2026-11-09',endsOn:'2026-11-10'}}}));
 await page.goto('/home');
 const badge=page.locator('main app-event-badge');
 await expect(badge.locator('.badge').first()).toHaveText('Event');
 await expect(badge.locator('time')).toHaveText('9 Nov');
 await expect(badge.locator('.text-bg-warning')).toHaveText('Event');
 await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Community festival',exact:true})}).click();
 await expect(page).toHaveURL(/\/events\/77$/);
 await expect(page.locator('app-event-badge')).toHaveCount(0);
 await expect(page.locator('main')).toContainText('9 Nov 2026');
});

for(const timezoneId of ['America/Los_Angeles','Asia/Tokyo']){
 test('landing page fills missing dates from the event API and uses IST in '+timezoneId,async({browser})=>{
  const context=await browser.newContext({timezoneId,baseURL:'http://127.0.0.1:4173'});const page=await context.newPage();
  try{
   await mockApi(page);await page.clock.install({time:new Date('2026-11-08T20:00:00Z')});
   const card={kind:'events',id:77,title:'Community festival',summary:'Local gathering',images:[],image:null,href:'/events/77'};
   const details={article:{name:'Community festival',location:'Udupi'},startsOn:'2026-11-08T20:00:00Z',endsOn:'2026-11-10'};
   await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Discover Udupi',intro:'Local discoveries',sectionTitle:'Featured',hero:card,features:[],sponsors:[]}}));
   await page.route(api+'/v1/events',r=>r.fulfill({json:[{id:77,details}]}));
   await page.route(api+'/v1/events/77',r=>r.fulfill({json:{id:77,details}}));
   await page.goto('/home');await expect(page.locator('app-event-badge time')).toHaveText('9 Nov');
   await expect(page.locator('app-event-badge .text-bg-warning')).toHaveText('Event');
   await page.getByRole('link').filter({has:page.getByRole('heading',{name:'Community festival',exact:true})}).click();
   await expect(page.locator('main')).toContainText('9 Nov 2026');await expect(page.locator('app-event-badge')).toHaveCount(0);
   await page.getByRole('link',{name:'All events',exact:false}).click();await expect(page.getByRole('heading',{name:'Community festival',exact:true})).toBeVisible();
   await expect(page.locator('main')).toContainText('9 Nov 2026');await expect(page.locator('app-event-badge')).toHaveCount(0);
  }finally{await context.close();}
 });
}

 test('email help signs in with an OTP and preserves the password option', async ({ page }) => {
  await mockApi(page);
  await page.route(api + '/v1/admin/email/request', route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'tejasvisacharya@gmail.com', purpose: 'email-sign-in' });
    return route.fulfill({ body: 'If this email belongs to an eligible administrator, a code has been sent.' });
  });
  await page.route(api + '/v1/admin/email/sign-in', route => {
    expect(route.request().postDataJSON()).toEqual({ email: 'tejasvisacharya@gmail.com', code: 'a1b2c3d4e5f60718293a4b5c6d7e8f90' });
    return route.fulfill({ body: token });
  });
  await page.goto('/admin');
  await page.getByRole('link', { name: 'Need help signing in?' }).click();
  await expect(page.getByRole('heading', { name: 'Help signing in' })).toBeVisible();
  await page.getByLabel('Admin email address').fill('tejasvisacharya@gmail.com');
  await page.getByRole('button', { name: 'Send email code' }).click();
  await expect(page.getByRole('button', { name: 'Resend code' })).toBeDisabled();
  await page.getByLabel('Email code').fill('a1b2c3d4e5f60718293a4b5c6d7e8f90');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();
  await expect(page).toHaveURL(/\/admindashboard$/);
 });

 test('mobile email recovery validates passwords and allows correction after a bad code', async ({ page }) => {
  await mockApi(page);
  let resetRequests = 0;
  await page.route(api + '/v1/admin/email/request', route => {
    expect(route.request().postDataJSON().purpose).toBe('password-reset');
    return route.fulfill({ body: 'If this email belongs to an eligible administrator, a code has been sent.' });
  });
  await page.route(api + '/v1/admin/email/reset-password', route => {
    resetRequests++;
    return route.fulfill(resetRequests === 1 ? { status: 401, body: '{}' } : { body: 'Password updated' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/forgotpassword');
  await page.getByRole('button', { name: 'Forgot password', exact: true }).click();
  await page.getByLabel('Admin email address').fill('tejasvisacharya@gmail.com');
  await page.getByRole('button', { name: 'Send email code' }).click();
  await page.getByLabel('Email code').fill('a1b2c3d4e5f60718293a4b5c6d7e8f90');
  await page.getByLabel('New password', { exact: true }).fill('new-fixture-password');
  await page.getByLabel('Confirm new password').fill('mismatching-password');
  await page.getByRole('button', { name: 'Reset password', exact: true }).click();
  await expect(page.getByText('The passwords must match.')).toBeVisible();
  expect(resetRequests).toBe(0);
  await page.getByLabel('Confirm new password').fill('new-fixture-password');
  await page.screenshot({ path: test.info().outputPath('email-help-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Reset password', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('incorrect, expired');
  await page.getByLabel('Email code').fill('1234567890abcdef1234567890abcdef');
  await page.getByRole('button', { name: 'Reset password', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Password updated');
  await page.getByRole('link', { name: 'Back to password sign in' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  expect(resetRequests).toBe(2);
 });

 test('admin can change password with live strength guidance and signs out afterward', async ({ page }) => {
  await mockApi(page);
  let changes = 0;
  await page.route(api + '/v1/admin/password/change', route => {
    changes++;
    expect(route.request().headers()['authorization']).toBe('Bearer ' + token);
    expect(route.request().postDataJSON()).toEqual({ currentPassword: 'fixture-password', password: 'cobalt meadow lantern otter' });
    return route.fulfill(changes === 1 ? { status: 403, body: '{}' } : { body: 'Password changed' });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin'); await signIn(page);
  await page.getByRole('link', { name: 'Change password', exact: true }).click();
  await expect(page).toHaveURL(/\/admindashboard\/change-password$/);
  await page.getByLabel('Current password', { exact: true }).fill('fixture-password');
  await page.getByLabel('New password', { exact: true }).fill('Password123456!');
  await expect(page.getByText('Very weak', { exact: true })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('cobalt meadow lantern otter');
  await expect(page.getByText('Strong', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show new password', exact: true }).click();
  await expect(page.getByLabel('New password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Hide new password', exact: true }).click();
  await page.getByLabel('Confirm new password').fill('different-password');
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  await expect(page.getByText('The passwords must match.')).toBeVisible(); expect(changes).toBe(0);
  await page.getByLabel('Confirm new password').fill('cobalt meadow lantern otter');
  await page.screenshot({ path: test.info().outputPath('change-password-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('current password is incorrect');
  await page.getByRole('button', { name: 'Change password', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('All sessions have been signed out');
  await page.getByRole('link', { name: 'Sign in with your new password' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await page.goto('/admindashboard/change-password');
  await expect(page).toHaveURL(/\/admin\?access=required$/);
 });

 test('email recovery shows password strength while choosing a replacement password', async ({ page }) => {
  await mockApi(page);
  await page.route(api + '/v1/admin/email/request', route => route.fulfill({ body: 'Code sent' }));
  await page.goto('/forgotpassword');
  await page.getByRole('button', { name: 'Forgot password', exact: true }).click();
  await page.getByLabel('Admin email address').fill('tejasvisacharya@gmail.com');
  await page.getByRole('button', { name: 'Send email code' }).click();
  await page.getByLabel('New password', { exact: true }).fill('111111111111111111');
  await expect(page.getByText('Very weak', { exact: true })).toBeVisible();
  await page.getByLabel('New password', { exact: true }).fill('cobalt meadow lantern otter');
  await expect(page.getByText('Strong', { exact: true })).toBeVisible();
 });

 test('expired email code accompanies resend to recover an exhausted delivery budget', async ({ page }) => {
  await mockApi(page);
  let deliveries = 0;
  await page.route(api + '/v1/admin/email/request', route => {
    const body = route.request().postDataJSON();
    expect(body.purpose).toBe('email-sign-in');
    expect(body.previousCode).toBe(deliveries++ === 0 ? undefined : 'a1b2c3d4e5f60718293a4b5c6d7e8f90');
    return route.fulfill({ body: 'Check your inbox.' });
  });
  await page.clock.install();
  await page.goto('/forgotpassword');
  await page.getByLabel('Admin email address').fill('tejasvisacharya@gmail.com');
  await page.getByRole('button', { name: 'Send email code' }).click();
  await expect(page.getByRole('button', { name: 'Resend code' })).toBeDisabled();
  await page.getByLabel('Email code').fill('a1b2c3d4e5f60718293a4b5c6d7e8f90');
  await page.clock.fastForward(301000);
  await page.getByRole('button', { name: 'Resend code' }).click();
  await expect.poll(() => deliveries).toBe(2);
 });

for (const category of ['nature','culture','food']) {
 test(`information links require a genuine external value in ${category}`, async ({page}) => {
  await mockApi(page);
  const values=[null,'','   ','https://udupi-darshan.web.app/food/example','https://example.invalid/visitor-info'];
  await page.route(new RegExp('/v1/'+category+'/[0-9]+$'), route => {
    const index=Number(new URL(route.request().url()).pathname.split('/').pop())-700;
    return route.fulfill({json:{id:700+index,name:'Information test',category,label:category,descr:'A local destination.',images:[],dontMissThese:[],keyPoints:[],discover:[],impInfo:[],howToVisit:null,link:values[index]}});
  });
  for (let index=0;index<values.length;index++) {
    await page.goto('/details/'+category+'/'+(700+index));
    await expect(page.getByRole('heading',{level:1,name:'Information test',exact:true})).toBeVisible();
    const link=page.getByRole('link',{name:'More information ↗',exact:true});
    if(index===values.length-1) await expect(link).toHaveAttribute('href','https://example.invalid/visitor-info');
    else await expect(link).toHaveCount(0);
  }
 });
}

test('event website follows the same optional external information rule',async({page})=>{
 await mockApi(page);
 let link='https://udupi-darshan.web.app/events/700';
 await page.route(api+'/v1/events/700',route=>route.fulfill({json:{id:700,details:{article:{name:'Local event',descr:'Community gathering',link,images:[]},startsOn:null,endsOn:null}}}));
 await page.goto('/events/700');await expect(page.getByRole('heading',{name:'Local event',exact:true})).toBeVisible();
 await expect(page.getByRole('link',{name:'Event website ↗'})).toHaveCount(0);
 link='https://example.invalid/event';await page.reload();
 await expect(page.getByRole('link',{name:'Event website ↗'})).toHaveAttribute('href',link);
});

test('food formatting is safe and legacy recommendations become distinct venues with working detail links',async({page})=>{
 await mockApi(page);await page.setViewportSize({width:1440,height:1100});
 const original={id:4,name:'Woodlands Restaurant',label:'Local food',category:'Food',location:'Udupi',descr:'A <b>traditional</b> restaurant with <i>freshly prepared</i> dishes.',images:[],keyPoints:['<strong>Cuisines</strong>: South Indian'],discover:['Try <em>filter coffee</em>.'],impInfo:['<b>Price range</b>: local menu','<script>window.foodInjected=true</script><b>Safe emphasis</b>'],howToVisit:{byCar:'Follow the <b>main road</b>.'},link:'https://udupi-darshan.web.app/food/woodlands',dontMissThese:[{name:'Copied feature',description:'Copied from another venue',imageUrl:'assets/images/h1.jpeg',link:'/woodlands-coffee'},{name:'Another copied feature',description:'Unrelated description',imageUrl:'assets/images/h1.jpeg',link:'/woodlands-snacks'}]};
 const food=(id:number,name:string,images:string[]=[])=>({...original,id,name,descr:'Visit '+name+' for a local food experience.',images,dontMissThese:[],keyPoints:[],discover:[],impInfo:[],link:'/food/'+id});
 const foods=[original,food(20,'Woodlands Restaurant'),food(5,'Cafe 7 Bees'),food(23,'Café 7 Bees'),food(10,'Ice Cream Parlour',['assets/images/Ideal_Ice_Cream.jpg']),food(11,'Coastal Kitchen')];
 await page.route(api+'/v1/food/getFood',route=>route.fulfill({json:foods}));
 await page.route(api+'/v1/destination-search',route=>route.fulfill({json:foods}));
 await page.route(/\/v1\/food\/[0-9]+$/,route=>route.fulfill({json:foods.find(item=>item.id===Number(new URL(route.request().url()).pathname.split('/').pop()))}));
 const images:string[]=[];page.on('request',request=>{if(request.resourceType()==='image')images.push(request.url());});
 await page.goto('/details/food/4');
 await expect(page.locator('.long-copy b')).toHaveText('traditional');await expect(page.locator('.long-copy i')).toHaveText('freshly prepared');
 await expect(page.locator('.destination-copy li strong')).toHaveText('Cuisines');
 await expect(page.locator('.destination-copy li em')).toHaveText('filter coffee');
 await expect(page.locator('.destination-copy script')).toHaveCount(0);await expect(page.locator('.destination-copy [onclick]')).toHaveCount(0);
 expect(await page.evaluate(()=>(window as any).foodInjected)).toBeUndefined();
 await expect(page.getByRole('link',{name:'More information ↗'})).toHaveCount(0);
 const cards=page.locator('section.ud-section').filter({has:page.getByRole('heading',{name:'Don’t miss these.',exact:true})});
 await expect(cards.getByRole('heading',{level:3})).toHaveText(['Cafe 7 Bees','Ice Cream Parlour','Coastal Kitchen']);
 await expect(cards.getByRole('link',{name:'View details',exact:true})).toHaveCount(3);
 await expect(cards.getByRole('img')).toHaveCount(1);await expect(cards.getByRole('img',{name:'Ice Cream Parlour',exact:true})).toHaveAttribute('src','assets/images/Ideal_Ice_Cream.jpg');
 await expect(cards).not.toContainText('Copied from another venue');expect(images.some(url=>url.includes('h1.jpeg'))).toBe(false);
 await cards.screenshot({path:test.info().outputPath('food-recommendations-desktop.png')});
 await page.setViewportSize({width:390,height:844});await cards.screenshot({path:test.info().outputPath('food-recommendations-mobile.png')});
 await expect(cards.getByRole('link',{name:'View details'}).first()).toBeVisible();
 await cards.getByRole('article').filter({has:page.getByRole('heading',{name:'Ice Cream Parlour',exact:true})}).getByRole('link',{name:'View details',exact:true}).click();
 await expect(page).toHaveURL(/\/food\/ice-cream-parlour$/);await expect(page.getByRole('heading',{level:1,name:'Ice Cream Parlour',exact:true})).toBeVisible();
});


async function mockLocalBusinessImages(page:Page){
 await page.route('https://example.org/ad-fixtures/**',route=>{
  const title=new URL(route.request().url()).pathname.split('/').pop()!.replace(/\.svg$/,'');
  return route.fulfill({contentType:'image/svg+xml',body:`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700"><rect width="1000" height="700" fill="#4a1220"/><circle cx="500" cy="310" r="230" fill="none" stroke="#e3b75a" stroke-width="3"/><text x="500" y="320" text-anchor="middle" font-family="Arial" font-size="56" font-weight="bold" fill="#e3b75a">${title}</text><text x="500" y="390" text-anchor="middle" font-family="Arial" font-size="26" fill="#f0d9a0">Local business in Udupi</text></svg>`});
 });
}
const businessAd=(id:number,width:number)=>({id,title:'Local shop '+id,imageUrl:'https://example.org/ad-fixtures/Shop-'+id+'.svg',images:['https://example.org/ad-fixtures/Shop-'+id+'.svg'],width,height:900,website:'',internalLink:'shop-'+id,description:'Traditional and contemporary local crafts, made with care in Udupi.',business:{tagline:'Made for everyday life',category:'Shopping',phone:'+91 90000 00000',address:'Udupi',openingHours:'10 am to 8 pm',mapsUrl:'https://maps.google.com/?q=Udupi',backgroundColor:'#4a1220',offerings:['Local gifts','Handmade crafts']}});

test('manual advertisement sizes produce full, half, third and quarter width cards regardless of image dimensions',async({page})=>{
 await mockApi(page);await mockLocalBusinessImages(page);await page.setViewportSize({width:1600,height:1000});
 let ads:any[]=[];await page.route(api+'/v1/ads',r=>r.fulfill({json:ads}));
 for(const [width,across,tier] of [[400,1,'large'],[1900,2,'medium'],[700,3,'small'],[2000,4,'xs']] as const){
  ads=Array.from({length:across+1},(_,i)=>({...businessAd(i+1,width),layoutSize:tier}));await page.goto('/advertisements');await page.reload();
  const tiles=page.locator('.ad-grid .ad-tile');await expect(tiles).toHaveCount(across+1);await expect(tiles.first()).toHaveAttribute('data-tier',tier);
  const boxes=await tiles.evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};}));
  for(let i=1;i<across;i++){expect(Math.abs(boxes[i].y-boxes[0].y)).toBeLessThan(2);expect(boxes[i].x).toBeGreaterThan(boxes[i-1].x);}
  expect(boxes[across].y).toBeGreaterThan(boxes[0].y);if(tier==='large')expect(boxes[0].h).toBe(720);
  await expect(tiles.first().locator('img')).toHaveCSS('object-fit','contain');
 }
 ads=[businessAd(1,1920),businessAd(2,1600),businessAd(3,1000),businessAd(4,700),businessAd(5,700),businessAd(6,1000),businessAd(7,700),businessAd(8,700),businessAd(9,700)];await page.reload();
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:test.info().outputPath('support-local-desktop.png'),fullPage:true,animations:'disabled'});
 await page.setViewportSize({width:390,height:844});await expect(page.locator('.ad-tile').first()).toHaveCSS('grid-column-start','span 12');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:test.info().outputPath('support-local-mobile.png'),fullPage:true,animations:'disabled'});
});

test('advertisement business pages preserve galleries, contacts and route changes',async({page})=>{
 await mockApi(page);await mockLocalBusinessImages(page);
 const first={...businessAd(71,1920),title:'Coastal Crafts',website:'https://example.org/crafts',images:['https://example.org/ad-fixtures/Coastal.svg','https://example.org/ad-fixtures/Workshop.svg'],description:'Discover <b>handmade</b> gifts.'};first.imageUrl=first.images[0];
 const second={...businessAd(72,800),title:'Neighbourhood Store',business:{...businessAd(72,800).business,tagline:''}};
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[first,second]}));
 await page.route(api+'/v1/ads/page/shop-71',r=>r.fulfill({json:first}));await page.route(api+'/v1/ads/page/shop-72',r=>r.fulfill({json:second}));
 await page.goto('/advertisements');
 const tile=page.locator('.ad-tile[data-id="71"]');await expect(tile).not.toContainText('handmade');await expect(tile.locator('.tagline')).toHaveText('Made for everyday life');await expect(tile.locator('.category')).toHaveText('Shopping');await expect(tile.getByRole('link',{name:'Call',exact:true})).toBeVisible();await expect(tile.getByText('View website',{exact:true})).toBeVisible();await expect(tile.getByText('View details',{exact:true})).toBeVisible();await expect(page.locator('.ad-tile[data-id="72"] .tagline')).toHaveCount(0);
 await expect(page.getByRole('link',{name:'View Coastal Crafts',exact:true}).last()).toHaveAttribute('target','_blank');await page.goto('/advertisements/shop-71');
 await expect(page).toHaveURL(/advertisements\/shop-71$/);await expect(page.getByRole('heading',{level:1})).toHaveText('Coastal Crafts');await expect(page.locator('.ad-description b')).toHaveText('handmade');
 await page.getByRole('button',{name:'View photo 2 of Coastal Crafts'}).click();await expect(page.locator('.gallery-main img')).toHaveAttribute('src',first.images[1]);
 await expect(page.locator('.contact-card a').filter({hasText:'Call'})).toHaveAttribute('href','tel:+919000000000');await expect(page.getByRole('heading',{name:'What they offer'})).toBeVisible();
 await page.setViewportSize({width:390,height:844});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:test.info().outputPath('local-business-mobile.png'),fullPage:true,animations:'disabled'});
 await expect(page.getByRole('link',{name:'View Neighbourhood Store',exact:true}).last()).toHaveAttribute('target','_blank');await page.goto('/advertisements/shop-72');await expect(page.getByRole('heading',{level:1})).toHaveText('Neighbourhood Store');await page.reload();await expect(page.getByRole('heading',{level:1})).toHaveText('Neighbourhood Store');
});

test('website-only advertisements and the prototype enquiry dialog remain usable on mobile',async({page})=>{
 await mockApi(page);await mockLocalBusinessImages(page);const ad={...businessAd(80,1920),internalLink:'',website:'https://example.org/website'};
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[ad]}));await page.goto('/advertisements');
 await expect(page.getByRole('link',{name:'View website for Local shop 80',exact:true})).toHaveAttribute('href',ad.website);await expect(page.getByRole('link',{name:'View website for Local shop 80',exact:true})).toHaveAttribute('target','_blank');
 await expect(page.locator('.ad-tile').getByText('View details',{exact:true})).toHaveCount(0);
 await page.route(api+'/v1/landing-layout',r=>r.fulfill({status:503,json:{}}));
 await page.setViewportSize({width:390,height:844});const open=page.getByRole('button',{name:'Grow with us',exact:true});await open.click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await expect(dialog.getByRole('status')).toContainText('Pricing is temporarily unavailable');await expect(dialog.locator('.price').filter({hasText:/^Ask us/})).toHaveCount(4);
 for(const name of ['Small','Medium','Large','Extra-small'])await expect(dialog.getByText(name,{exact:true})).toBeVisible();
 await dialog.screenshot({path:test.info().outputPath('grow-with-us-mobile.png')});await page.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await expect(open).toBeFocused();
});

test('advertisement editor saves business fields and gallery dimensions from the uploaded image',async({page})=>{
 await mockApi(page);let saved:any;await page.route(api+'/v1/admin/content/ads',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:999,kind:'ads'}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Add Ads/}).click();
 await page.getByLabel('Title',{exact:false}).fill('Local crafts');await page.getByLabel('Internal link',{exact:true}).fill('/advertisements/local-crafts');
 await page.getByLabel('Tagline',{exact:true}).fill('Handmade in Udupi');await page.getByLabel('Business category',{exact:true}).fill('Shopping');await page.getByLabel('Phone',{exact:true}).fill('+91 90000 00000');await page.getByLabel('Address',{exact:true}).fill('Car Street, Udupi');await page.getByLabel('Opening hours',{exact:true}).fill('10 am to 8 pm');await page.getByLabel('What they offer',{exact:true}).fill('Local gifts\nRepairs');
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=1800;c.height=900;c.getContext('2d')!.fillRect(0,0,1800,900);return c.toDataURL('image/png').split(',')[1];});
 await page.getByLabel('Ad image',{exact:true}).setInputFiles([{name:'wide.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')},photoFile('second.png')]);await expect(page.getByRole('status').filter({hasText:'Main image:'})).toContainText('1800 × 900');
 await page.getByRole('button',{name:'Publish Ad',exact:true}).click();await expect(page.getByRole('heading',{name:'Published successfully',exact:true})).toBeVisible();
 expect(saved.internalLink).toBe('local-crafts');expect(saved.images).toHaveLength(2);expect(saved.width).toBe(1800);expect(saved.business.tagline).toBe('Handmade in Udupi');expect(saved.business.offerings).toEqual(['Local gifts','Repairs']);
});


test('dashboard advertisement layout drag, resize, discard and save persist on the public page',async({page})=>{
 await mockApi(page);await mockLocalBusinessImages(page);await page.setViewportSize({width:1500,height:1000});
 const ads=[businessAd(1,400),businessAd(2,1900),businessAd(3,800),businessAd(4,2100)];
 let state={revision:'original',items:ads.map(ad=>({id:ad.id,size:'small'}))};let saves=0;
 await page.route(api+'/v1/admin/advertisement-layout',r=>{
  expect(r.request().headers()['authorization']).toBe('Bearer '+token);
  if(r.request().method()==='PUT'){const body=r.request().postDataJSON();expect(body.revision).toBe(state.revision);state={revision:'saved-'+(++saves),items:body.items};}
  return r.fulfill({json:state});
 });
 await page.route(api+'/v1/ads',r=>r.fulfill({json:state.items.map(item=>({...ads.find(ad=>ad.id===item.id),layoutSize:item.size}))}));
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:'Edit advertisement layout'}).click();
 const cards=page.locator('.canvas article');await expect(cards).toHaveCount(4);await expect(page.getByRole('button',{name:'Save layout',exact:true})).toBeDisabled();
 await page.getByRole('combobox',{name:'Size for Local shop 1'}).selectOption('large');await page.getByRole('combobox',{name:'Size for Local shop 2'}).selectOption('medium');
 await page.getByRole('combobox',{name:'Size for Local shop 3'}).selectOption('xs');
 const drag=await page.evaluateHandle(()=>new DataTransfer());
 await cards.nth(3).locator('.drag-handle').dispatchEvent('dragstart',{dataTransfer:drag});await cards.nth(0).dispatchEvent('dragover',{dataTransfer:drag});await cards.nth(0).dispatchEvent('drop',{dataTransfer:drag});
 await expect(cards.first()).toHaveAttribute('data-id','4');await expect(page.getByText('Unsaved changes',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Save layout',exact:true}).click();await expect(page.getByRole('status')).toContainText('Layout saved');expect(saves).toBe(1);
 expect(state.items).toEqual([{id:4,size:'small'},{id:1,size:'large'},{id:2,size:'medium'},{id:3,size:'xs'}]);
 await page.getByRole('button',{name:'Move Local shop 1 up',exact:true}).click();await page.getByRole('button',{name:'Discard changes'}).click();await expect(cards.first()).toHaveAttribute('data-id','4');
 await page.screenshot({path:test.info().outputPath('advertisement-layout-desktop.png'),fullPage:true});
 await page.reload();await signIn(page);await page.getByRole('link',{name:'Edit advertisement layout'}).click();await expect(cards.first()).toHaveAttribute('data-id','4');await expect(page.getByRole('combobox',{name:'Size for Local shop 1'})).toHaveValue('large');
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.getByRole('button',{name:'Move Local shop 1 up',exact:true}).click();await page.getByRole('button',{name:'Save layout',exact:true}).click();await expect(page.getByRole('status')).toContainText('Layout saved');
 await page.screenshot({path:test.info().outputPath('advertisement-layout-mobile.png'),fullPage:true});
 await page.goto('/advertisements');await expect(page.locator('.ad-tile').first()).toHaveAttribute('data-id','1');await expect(page.locator('.ad-tile').first()).toHaveAttribute('data-tier','large');
});

test('advertisement layout keeps unsaved work on conflicts, errors and cancelled navigation',async({page})=>{
 await mockApi(page);await mockLocalBusinessImages(page);let gets=0;let conflict=true;
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[businessAd(1,1900)]}));
 await page.route(api+'/v1/admin/advertisement-layout',r=>{
  if(r.request().method()==='PUT')return r.fulfill({status:conflict?409:503,json:{detail:'Failed'}});
  gets++;return r.fulfill({json:{revision:'r1',items:[{id:1,size:'small'}]}});
 });
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:'Edit advertisement layout'}).click();
 const size=page.getByRole('combobox',{name:'Size for Local shop 1'});await size.selectOption('large');await page.getByRole('button',{name:'Save layout',exact:true}).click();await expect(page.getByRole('alert')).toContainText('changed since');await expect(size).toHaveValue('large');
 page.once('dialog',d=>d.dismiss());await page.getByRole('link',{name:'← Admin dashboard'}).click();await expect(page).toHaveURL(/admindashboard\/advertisements$/);
 conflict=false;await page.getByRole('button',{name:'Save layout',exact:true}).click();await expect(page.getByRole('alert')).toContainText('Could not confirm');await expect(size).toHaveValue('large');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Reload',exact:true}).click();await expect(size).toHaveValue('small');expect(gets).toBe(2);
});


test('homepage sponsored cards change shape for one to five per row and center incomplete rows',async({page})=>{
 await mockApi(page);await page.setViewportSize({width:1600,height:1000});let columns=3;
 const sponsors=Array.from({length:7},(_,i)=>({kind:'ads',id:i+1,title:'Sponsor '+(i+1),summary:'Advertisement',images:['assets/images/ads2.png'],image:'assets/images/ads2.png',href:'/advertisements/'+(i+1)}));
 await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Local discoveries',intro:'Explore Udupi',sectionTitle:'Featured',hero:null,features:[],sponsors,sponsorsPerRow:columns}}));
 for(const count of [1,2,3,4,5]){
  columns=count;await page.goto('/home');await page.reload();const cards=page.locator('.sponsors .home-card');await expect(cards).toHaveCount(7);
  const boxes=await cards.evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};}));
  const grid=await page.locator('.sponsors .home-grid').boundingBox();expect(grid).not.toBeNull();
  for(let i=1;i<count;i++)expect(Math.abs(boxes[i].y-boxes[0].y)).toBeLessThan(2);
  expect(boxes[count].y).toBeGreaterThan(boxes[0].y);
  const remaining=7%count;if(remaining){const last=boxes.slice(-remaining);const center=(last[0].x+last.at(-1)!.x+last.at(-1)!.w)/2;expect(Math.abs(center-(grid!.x+grid!.width/2))).toBeLessThan(2);}
  await expect(cards.first().locator('img')).toHaveCSS('object-fit','contain');
  const body=await cards.first().locator(':scope > a').boundingBox();expect(Math.abs(body!.width/body!.height-[4,1.6,4/3,1,.75][count-1])).toBeLessThan(.02);
  const photo=await cards.first().locator('.photo').boundingBox();const copy=await cards.first().locator('.copy').boundingBox();
  if(count===1)expect(copy!.x).toBeGreaterThan(photo!.x);else expect(copy!.y).toBeGreaterThan(photo!.y);
  await page.locator('.sponsors').screenshot({path:test.info().outputPath('homepage-sponsored-shape-'+count+'.png')});
 }
 await page.locator('.sponsors').screenshot({path:test.info().outputPath('homepage-sponsored-five-columns.png')});
 await page.setViewportSize({width:390,height:844});const cards=page.locator('.sponsors .home-card');const b=await cards.evaluateAll(nodes=>nodes.map(n=>{const b=n.getBoundingClientRect();return {x:b.x,y:b.y};}));expect(b[1].y).toBeGreaterThan(b[0].y);expect(Math.abs(b[0].x-b[1].x)).toBeLessThan(1);const mobileBody=await cards.first().locator(':scope > a').boundingBox();expect(Math.abs(mobileBody!.width/mobileBody!.height-4/3)).toBeLessThan(.02);expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('homepage editor saves advertisement row count and publishes more than four sponsors',async({page})=>{
 const home=await mockHomepage(page,6);await page.setViewportSize({width:1900,height:1100});await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:'Customize homepage',exact:false}).click();
 await page.getByLabel('Partner section heading',{exact:true}).fill('Our neighbourhood partners');await expect(page.locator('app-homepage-view .sponsors h2')).toHaveText('Our neighbourhood partners');
 for(const [name,price] of [['Large','₹5,000'],['Medium','₹3,000'],['Small','₹2,000'],['Extra-small','₹1,000']]){await page.getByLabel(name+' price',{exact:true}).fill(price);await page.getByLabel(name+' pricing note',{exact:true}).fill('per month');}
 await page.getByRole('button',{name:'Preview Grow with us',exact:true}).click();const previewPricing=page.getByRole('dialog');await expect(previewPricing).toContainText('₹5,000');await expect(previewPricing).toContainText('₹1,000');await expect(previewPricing.getByRole('link',{name:'udupidarshan88@gmail.com',exact:true})).toHaveAttribute('href','mailto:udupidarshan88@gmail.com');await previewPricing.getByRole('button',{name:'Close',exact:true}).click();
 const library=page.getByRole('complementary',{name:'Card library'});await library.locator('.library-card').filter({has:page.getByRole('heading',{name:'Beach spotlight',exact:true})}).getByRole('button',{name:'Set as spotlight'}).click();
 await page.getByLabel('Content type',{exact:true}).selectOption('ads');for(const button of await library.getByRole('button',{name:'Add to Sponsored',exact:true}).all())await button.click();
 await expect(page.locator('app-homepage-view .sponsors .home-card')).toHaveCount(7);const rowCount=page.getByRole('combobox',{name:'Advertisements per row',exact:true});
 for(const [count,ratio] of [[1,4],[2,1.6],[3,4/3],[4,1],[5,.75]]){await rowCount.selectOption({label:count+' '+(count===1?'card':'cards')+' per row'});const body=await page.locator('app-homepage-view .sponsors .home-card a').first().boundingBox();expect(Math.abs(body!.width/body!.height-ratio)).toBeLessThan(.03);}
 await page.getByRole('button',{name:'Save draft',exact:true}).click();await expect(page.getByRole('status')).toContainText('Draft saved');expect((home.state.draft as any).sponsorsPerRow).toBe(5);expect(home.state.published).toBe(false);expect((home.state.draft as any).adPricing.large).toEqual({price:'₹5,000',note:'per month'});expect((home.state.draft as any).sponsorsTitle).toBe('Our neighbourhood partners');
 await page.reload();await signIn(page);await page.getByRole('link',{name:'Customize homepage',exact:false}).click();await expect(page.getByRole('combobox',{name:'Advertisements per row',exact:true})).toHaveValue('4: 5');await expect(page.getByLabel('Partner section heading',{exact:true})).toHaveValue('Our neighbourhood partners');await expect(page.getByLabel('Large price',{exact:true})).toHaveValue('₹5,000');
 await page.getByRole('button',{name:'Publish homepage',exact:true}).click();await expect(page.getByRole('status')).toContainText('Homepage published');await page.goto('/home');await expect(page.locator('.sponsors h2')).toHaveText('Our neighbourhood partners');await expect(page.getByRole('region',{name:'Our neighbourhood partners',exact:true})).toBeVisible();await expect(page.locator('.sponsors .home-card')).toHaveCount(7);
 const b=await page.locator('.sponsors .home-card').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));expect(Math.abs(b[4]-b[0])).toBeLessThan(2);expect(b[5]).toBeGreaterThan(b[0]);await page.goto('/advertisements');await page.getByRole('button',{name:'Grow with us',exact:true}).click();const publicPricing=page.getByRole('dialog');await expect(publicPricing).toContainText('₹5,000');await expect(publicPricing).toContainText('₹1,000');await expect(publicPricing.getByRole('link',{name:'Write to us',exact:true})).toHaveAttribute('href',/mailto:udupidarshan88@gmail\.com/);await publicPricing.screenshot({path:test.info().outputPath('advertisement-pricing-desktop.png')});await page.setViewportSize({width:390,height:844});expect(await publicPricing.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);await publicPricing.screenshot({path:test.info().outputPath('advertisement-pricing-mobile.png')});
});


test('optional advertisement destinations open new tabs and display-only ads have no links',async({page,context})=>{
 await mockApi(page);await mockLocalBusinessImages(page);
 const ads=[{...businessAd(1,1000),internalLink:'shop-1',website:''},{...businessAd(2,1000),internalLink:'',website:'https://example.org/business'},{...businessAd(3,1000),business:{},internalLink:'',website:''},{...businessAd(4,1000),internalLink:'shop-4',website:'https://example.org/business'}];
 await page.route(api+'/v1/ads',r=>r.fulfill({json:ads}));await context.route(api+'/v1/ads',r=>r.fulfill({json:ads}));await context.route(api+'/v1/ads/page/shop-1',r=>r.fulfill({json:ads[0]}));await context.route(api+'/v1/ads/page/shop-4',r=>r.fulfill({json:ads[3]}));
 await context.route('https://example.org/business',r=>r.fulfill({contentType:'text/html',body:'<h1>Business website</h1>'}));
 await page.goto('/advertisements');await expect(page.locator('.ad-tile')).toHaveCount(4);const card=(id:number)=>page.locator('.ad-tile[data-id="'+id+'"]');
 await expect(card(3).locator('a[href]')).toHaveCount(0);await expect(card(3)).not.toContainText('View details');await expect(card(4).getByText('View details',{exact:true})).toBeVisible();await expect(card(4).getByText('View website',{exact:true})).toBeVisible();await expect(card(4).locator('.tile-image')).toHaveAttribute('href','/advertisements/shop-4');
 const internalPromise=page.waitForEvent('popup');await card(1).getByText('View details',{exact:true}).click();const internal=await internalPromise;await expect(internal).toHaveURL(/advertisements\/shop-1$/);await expect(internal.getByRole('heading',{level:1})).toHaveText('Local shop 1');await expect(page).toHaveURL(/\/advertisements$/);await internal.close();
 const bothPromise=page.waitForEvent('popup');await card(4).locator('.tile-image').click();const both=await bothPromise;await expect(both).toHaveURL(/advertisements\/shop-4$/);await expect(both.getByRole('link',{name:'View website',exact:true})).toHaveAttribute('href','https://example.org/business');const websitePromise=both.waitForEvent('popup');await both.getByRole('link',{name:'View website',exact:true}).click();const website=await websitePromise;await expect(website).toHaveURL('https://example.org/business');await expect(both).toHaveURL(/advertisements\/shop-4$/);await website.close();await both.close();
 const externalPromise=page.waitForEvent('popup');await card(2).getByText('View website',{exact:true}).click();const external=await externalPromise;await expect(external).toHaveURL('https://example.org/business');await expect(page).toHaveURL(/\/advertisements$/);await external.close();
});

test('advertisement add and edit accept blank links without redundant dashboard return',async({page})=>{
 await mockApi(page);let saved:any;await page.route(api+'/v1/admin/content/ads',r=>{saved=multipartRecord(r.request()).data;return r.fulfill({json:{id:90,kind:'ads'}});});
 await page.goto('/admin');await signIn(page);await page.getByRole('link',{name:/Add Ads/}).click();await page.getByLabel('Title',{exact:false}).fill('Display only');await page.getByLabel('Ad image',{exact:true}).setInputFiles(photoFile());
 await page.getByRole('button',{name:'Publish Ad',exact:true}).click();await expect(page.getByRole('heading',{name:'Published successfully',exact:true})).toBeVisible();expect(saved.internalLink).toBe('');expect(saved.website).toBe('');await expect(page.getByRole('link',{name:'Return to dashboard',exact:true})).toHaveCount(0);await expect(page.getByRole('link',{name:'Back to records',exact:true})).toBeVisible();
 await page.route(api+'/v1/ads/90',r=>r.fulfill({json:{id:90,title:'Display only',imageUrl:'assets/images/ads2.png',internalLink:null,website:''}}));
 await page.route(api+'/v1/ads',r=>r.fulfill({json:[{id:90,title:'Display only',imageUrl:'assets/images/ads2.png'}]}));
 await page.getByRole('link',{name:'Back to records',exact:true}).click();
 await page.getByRole('link',{name:'Edit Display only',exact:true}).click();
 await expect(page.getByLabel('Internal link',{exact:true})).toHaveValue('');
});


test('homepage ad cards show both destination buttons or just the available destination',async({page})=>{
 await mockApi(page);
 const card=(id:number,internalHref:string|null,website:string|null)=>({kind:'ads',id,title:'Homepage sponsor '+id,summary:'Advertisement',images:['assets/images/ads2.png'],image:'assets/images/ads2.png',href:internalHref||website,internalHref,website});
 const sponsors=[card(1,'/advertisements/shop-1','https://example.org/shop-1'),card(2,null,'https://example.org/shop-2'),card(3,'/advertisements/shop-3',null),card(4,null,null)];
 await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Discover local',intro:'Udupi businesses',sectionTitle:'Featured',hero:null,features:[],sponsors,sponsorsPerRow:4}}));
 await page.goto('/home');const cards=page.locator('.sponsors .home-card');await expect(cards).toHaveCount(4);
 await expect(cards.nth(0).getByRole('link',{name:'View details for Homepage sponsor 1'})).toHaveAttribute('href','/advertisements/shop-1');await expect(cards.nth(0).getByRole('link',{name:'View website for Homepage sponsor 1'})).toHaveAttribute('href','https://example.org/shop-1');
 await expect(cards.nth(0).locator('a').first()).toHaveAttribute('href','/advertisements/shop-1');
 await expect(cards.nth(1).getByText('View details',{exact:true})).toHaveCount(0);await expect(cards.nth(1).getByText('View website',{exact:true})).toBeVisible();await expect(cards.nth(2).getByText('View website',{exact:true})).toHaveCount(0);await expect(cards.nth(2).getByText('View details',{exact:true})).toBeVisible();await expect(cards.nth(3).locator('a[href]')).toHaveCount(0);
 for(const link of await page.locator('.sponsor-actions a').all()){await expect(link).toHaveAttribute('target','_blank');await expect(link).toHaveAttribute('rel','noopener noreferrer');}
 await page.setViewportSize({width:390,height:844});await expect(cards.nth(0).getByText('View website',{exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('clean URLs survive reloads and old bookmarks keep their query', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await expect(page.locator('app-root')).not.toBeEmpty();
  await expect(page).toHaveTitle('Udupi Darshan');
  await page.goto('/#/food');
  await expect(page).toHaveURL('/food');
  await expect(page).toHaveTitle(/Udupi Food/);
  await page.goto('about:blank');
  await page.goto('/#/nature?from=bookmark');
  await expect(page).toHaveURL('/nature?from=bookmark');
  await expect(page).toHaveTitle(/Nature in Udupi/);
  await page.reload();
  await expect(page).toHaveTitle(/Nature in Udupi/);
  await expect(page).toHaveURL('/nature?from=bookmark');
});

test('phone-only businesses can be called and related ads always use Small',async({page})=>{
  await mockApi(page);
  const ads=[
    {...businessAd(11,1000),layoutSize:'large',internalLink:'',website:'',business:{phone:'+91 90000 00000'}},
    {...businessAd(21,1000),layoutSize:'medium',internalLink:'shop-21',website:'https://example.org/shop',business:{phone:'+91 98888 00000'}},
    {...businessAd(31,1000),layoutSize:'xs',internalLink:'',website:'',business:{phone:'invalid'}},
  ].map(ad=>({...ad,imageUrl:'assets/images/ads2.png',images:['assets/images/ads2.png']}));
  await page.route(api+'/v1/ads',r=>r.fulfill({json:ads}));
  await page.route(api+'/v1/ads/page/shop-21',r=>r.fulfill({json:ads[1]}));
  const sponsors=[ads[2],ads[1],ads[0]].map(ad=>({kind:'ads',id:ad.id,title:ad.title,summary:'',images:ad.images,image:ad.imageUrl,href:ad.website,website:ad.website,internalHref:ad.internalLink?'/advertisements/'+ad.internalLink:null}));
  await page.route(api+'/v1/landing-layout',r=>r.fulfill({json:{configured:true,title:'Home',intro:'Explore',hero:null,features:[],sponsors}}));
  await page.goto('/');
  await expect(page).toHaveTitle('Udupi Darshan');
  await expect(page.getByRole('link',{name:'Call Local shop 11'})).toHaveAttribute('href','tel:+919000000000');
  await expect(page.getByRole('link',{name:'Call Local shop 21'})).toHaveAttribute('href','tel:+919888800000');
  await expect(page.locator('.sponsors a[href^="tel:"]')).toHaveCount(2);
  await page.goto('/advertisements');
  const tiles=page.locator('.ad-grid .ad-tile');
  await expect(tiles.first()).toHaveAttribute('data-tier','large');
  await expect(tiles.first().locator('a[href]')).toHaveCount(1);
  await expect(tiles.first().getByText('Call',{exact:true})).toHaveAttribute('href','tel:+919000000000');
  await expect(tiles.nth(1)).toHaveAttribute('data-tier','medium');
  await expect(tiles.nth(2)).toHaveAttribute('data-tier','xs');
  await page.goto('/advertisements/shop-21');
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:844});
    await expect(tiles).toHaveCount(2);
    await expect(page.locator('.ad-grid [data-tier="small"]')).toHaveCount(2);
    await expect(tiles.first().getByText('Call',{exact:true})).toHaveAttribute('href','tel:+919000000000');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

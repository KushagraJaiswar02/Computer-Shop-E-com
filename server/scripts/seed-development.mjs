import { randomBytes } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoClient } from 'mongodb';
import { connectDatabase } from '../dist/config/database.js';
import { readEnvironment } from '../dist/config/env.js';
import { registerCustomer } from '../dist/auth/service.js';
import { User } from '../dist/models/User.js';
import { importStorefrontCategories } from '../dist/catalog/seed.js';
import { createBrand, createProduct } from '../dist/catalog/validation.js';


const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const serverDirectory = path.resolve(scriptDirectory, '..');
const credentialsPath = path.join(serverDirectory, '.dev-credentials.json');
const environment = readEnvironment();
const clientOptions = new MongoClient(environment.MONGODB_URI).options;

const ownerDemo = process.argv.includes('--owner-demo');
const catalogueOnly = ownerDemo || process.argv.includes('--catalogue-only');
const permitted = clientOptions.dbName === 'compshop_dev' || (catalogueOnly && clientOptions.dbName === 'test');
if (ownerDemo) {
  if (environment.NODE_ENV !== 'production' || clientOptions.dbName !== 'compshop_demo') {
    throw new Error('--owner-demo requires NODE_ENV=production and the dedicated compshop_demo database.');
  }
} else if (environment.NODE_ENV !== 'development' || !permitted) {
  throw new Error('Use the development database compshop_dev, or --catalogue-only for the local development API on test.');
}
const fixtures = JSON.parse(await readFile(new URL('./development-products.json', import.meta.url), 'utf8'));
const products = fixtures.map(row => {
  const attributes = Object.entries(row.specs).map(([name,value]) => ({name,value}));
  const slug = (ownerDemo ? 'demo-catalog-' : 'dev-catalog-') + row.id;
  const facts = attributes.map(attribute => attribute.name + ': ' + attribute.value).join('. ');
  const product = createProduct.parse({
    slug, sku:(ownerDemo ? 'DEMO-CATALOG-' : 'DEV-CATALOG-') + row.id, name:row.name, brandName:row.brand,
    brandId:row.brand.toLowerCase().replace(/[^a-z0-9]+/g,'-'), categoryId:row.category, subcategoryId:row.subcategory,
    priceMinor:row.priceMinor, originalPriceMinor:row.compareMinor, images:[row.image],attributes,
    shortDescription:row.name, description:row.name + '. ' + facts + '.',
    isFeatured:row.stock === 18, allowBackorder:false,
  });
  return {...product,_id:slug,stock:row.stock,reserved:0,published:row.published,archived:false,
    discountPercent:Math.round(100*(1-row.priceMinor/row.compareMinor))};
});

await (async () => {
  let connection;
  try {
    connection = await connectDatabase(environment.MONGODB_URI);
    if (!catalogueOnly) {
      const credentialRecords = await loadCredentials();
      const credentialFileExists = credentialRecords !== null;
      const credentialFile = credentialRecords ?? {
        generatedAt:new Date().toISOString(),
        customers:{
          'customer-a':{email:'dev.customer.a@example.test',password:randomBytes(24).toString('base64url')},
          'customer-b':{email:'dev.customer.b@example.test',password:randomBytes(24).toString('base64url')},
        },
      };
      for (const account of Object.values(credentialFile.customers)) {
        if (await User.exists({email:account.email})) {
          if (!credentialFileExists) throw new Error('A seeded customer already exists but the ignored credential file is missing. Refusing to change user credentials.');
        } else {
          const label = account.email === credentialFile.customers['customer-a'].email ? 'Customer A' : 'Customer B';
          await registerCustomer({name:label,email:account.email,password:account.password});
        }
      }
      if (!credentialFileExists) {
        await writeFile(credentialsPath,JSON.stringify(credentialFile,null,2)+'\n',{flag:'wx',mode:0o600});
        await chmod(credentialsPath,0o600);
      }

    }
    const imported = await importStorefrontCategories(connection);
    const db = connection.db;
    const collection = db.collection('products');
    if (ownerDemo) {
      for (const [id, name] of new Map(products.map(({ brandId, brandName }) => [brandId, brandName]))) {
        const { slug, ...brand } = createBrand.parse({ slug: id, name });
        const now = new Date();
        await db.collection('brands').updateOne({ _id: slug }, {
          $setOnInsert: { ...brand, createdAt: now, updatedAt: now },
        }, { upsert: true });
      }
    }
    let inserted = 0;
    for (const product of products) {
      const created = await connection.getClient().withSession(session => session.withTransaction(async () => {
        const existing = await collection.findOne({$or:[{_id:product._id},{sku:product.sku}]},{session});
        if (existing) {
          if (existing._id !== product._id) throw new Error('Seed SKU collision: ' + product.sku);
          return false;
        }
        const category = await db.collection('categories').updateOne({_id:product.subcategoryId,parentId:product.categoryId},
          {$inc:{revision:1}},{session});
        if (!category.matchedCount) throw new Error('Invalid category relationship: ' + product.sku);
        const now = new Date();
        await collection.insertOne({...product,createdAt:now,updatedAt:now},{session});
        await db.collection('catalogAudit').insertOne({_id:'seed:'+product.sku,actorId:ownerDemo ? 'owner-demo-seed' : 'development-seed',
          action:'product.create',target:product._id,delta:product.stock,stock:product.stock,at:now},{session});
        return true;
      }));
      if (created) inserted++;
    }
    console.info({database:db.databaseName,categoriesImported:imported,inserted,existing:products.length-inserted});
  } finally {
    await mongoose.disconnect();
  }
})();

async function loadCredentials() {
  try {
    return JSON.parse(await readFile(credentialsPath,'utf8'));
  } catch(error) {
    if (error.code==='ENOENT') return null;
    throw error;
  }
}

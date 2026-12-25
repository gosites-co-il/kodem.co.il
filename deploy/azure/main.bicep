metadata description = 'Kodem platform on Azure Container Apps, backed by Azure Database for PostgreSQL Flexible Server.'

targetScope = 'resourceGroup'

@description('Short environment name. Used as a suffix on resource names.')
@allowed(['dev', 'prod'])
param environmentName string

@description('Azure region for all resources.')
param location string = resourceGroup().location

@description('Name of the existing Azure Container Registry holding the kodem images. Created by deploy/azure/bootstrap-azure.sh.')
param containerRegistryName string

@description('Name of the existing user-assigned identity the container apps run as. Created by deploy/azure/bootstrap-azure.sh, which also grants it AcrPull on the registry.')
param managedIdentityName string = ''

@description('Image tag to deploy for all services (app, api, worker, marketing). Must be unique per deploy — the git SHA — because reusing a mutable tag like dev does not make Container Apps pull the new image.')
param imageTag string

@description('Custom domain for the web app, e.g. app.kodem.co.il (prod) or app.dev.kodem.co.il (dev). Requires the CNAME and asuid TXT records to exist first; see deploy/azure/README.md. Leave empty to serve on the generated Container Apps FQDN.')
param appCustomDomain string = ''

@description('Custom domain for the api, e.g. api.kodem.co.il (prod) or api.dev.kodem.co.il (dev). Same DNS prerequisites as appCustomDomain. Leave empty to serve on the generated Container Apps FQDN.')
param apiCustomDomain string = ''

@description('Custom domain for the marketing site, e.g. kodem.co.il (prod) or dev.kodem.co.il (dev). Same DNS prerequisites as appCustomDomain; apex domains use HTTP certificate validation.')
param marketingCustomDomain string = ''

@description('Bind the issued app managed certificate. The first apply of a hostname registers it with no certificate (Disabled) so one can be issued under the stable name; a later apply with this set attaches it (SniEnabled).')
param bindAppCertificate bool = false

@description('Bind the issued api managed certificate. Same two-step as bindAppCertificate.')
param bindApiCertificate bool = false

@description('Let api replicas run prisma migrate deploy on start. The deploy normally runs migrations once through the kodem-migrate job before rolling out, and sets this true only when that job does not exist yet (a new environment, or the first deploy that introduces it).')
param apiMigrateOnStart bool = false

@description('Bind the issued marketing managed certificate. Same two-step as bindAppCertificate.')
param bindMarketingCertificate bool = false

@description('PostgreSQL administrator login.')
param postgresAdminUser string = 'kodem'

@secure()
@description('PostgreSQL administrator password.')
param postgresAdminPassword string

@secure()
@description('Secret used to sign API access tokens.')
param jwtSecret string

@description('Google OAuth client id. Leave empty to boot with a placeholder.')
param googleClientId string = ''

@secure()
@description('Google OAuth client secret. Leave empty to boot with a placeholder.')
param googleClientSecret string = ''

@description('Google Sheets Connection OAuth client id. Leave empty to disable Sheets connect.')
param googleSheetsClientId string = ''

@secure()
@description('Google Sheets Connection OAuth client secret.')
param googleSheetsClientSecret string = ''

@description('Google Analytics Connection OAuth client id.')
param googleAnalyticsClientId string = ''

@secure()
@description('Google Analytics Connection OAuth client secret.')
param googleAnalyticsClientSecret string = ''

@description('Google Business Profile Connection OAuth client id.')
param googleBusinessClientId string = ''

@secure()
@description('Google Business Profile Connection OAuth client secret.')
param googleBusinessClientSecret string = ''

@description('Google Workspace Connection OAuth client id.')
param googleWorkspaceClientId string = ''

@secure()
@description('Google Workspace Connection OAuth client secret.')
param googleWorkspaceClientSecret string = ''

@description('Meta Facebook Connection OAuth client id (not login FACEBOOK_CLIENT_ID).')
param metaFacebookClientId string = ''

@secure()
@description('Meta Facebook Connection OAuth client secret.')
param metaFacebookClientSecret string = ''

@description('Meta Instagram Connection OAuth client id.')
param metaInstagramClientId string = ''

@secure()
@description('Meta Instagram Connection OAuth client secret.')
param metaInstagramClientSecret string = ''

@description('Meta WhatsApp Connection OAuth client id.')
param metaWhatsappClientId string = ''

@secure()
@description('Meta WhatsApp Connection OAuth client secret.')
param metaWhatsappClientSecret string = ''

@description('Meta WhatsApp Embedded Signup (Facebook Login for Business) configuration id.')
param metaWhatsappEmbeddedSignupConfigId string = ''

@secure()
@description('Meta app secret for webhook signature verification.')
param metaAppSecret string = ''

@secure()
@description('Meta webhook verify token (hub.verify_token).')
param metaWebhookVerifyToken string = ''

@secure()
@description('AES key material for encrypting workspace connection credentials. Leave empty for a deploy placeholder (set a real secret before using Connections).')
param connectionCredentialsKey string = ''

@description('GitHub OAuth client id. Leave empty to boot with a placeholder.')
param githubClientId string = ''

@secure()
@description('GitHub OAuth client secret. Leave empty to boot with a placeholder.')
param githubClientSecret string = ''

@description('Facebook OAuth client id. Leave empty to boot with a placeholder.')
param facebookClientId string = ''

@secure()
@description('Facebook OAuth client secret. Leave empty to boot with a placeholder.')
param facebookClientSecret string = ''

@description('Admin inbox for new-user signup alerts (used when FEATURE_FLAG_ENV=production).')
param signupAdminEmail string = 'admin@kodem.co.il'

@description('Platform super-admin login email. Daily password still applies.')
param superAdminEmail string = 'dev@kodem.co.il'

@description('System mail From address (Resend).')
param mailFrom string = 'noreply@kodem.co.il'

@allowed(['stub', 'resend'])
@description('System/transactional mail provider (auth, invites, user notifications).')
param systemMailProvider string = 'stub'

@secure()
@description('Resend API key when systemMailProvider=resend.')
param resendApiKey string = ''

@description('OpenAI-compatible provider id: openai, gemini, grok, or nvidia. Empty keeps the fact-based stub.')
param aiProvider string = ''

@secure()
@description('API key for AI_PROVIDER. Empty still boots the API.')
param aiApiKey string = ''

@description('Business name search (web search) provider: openai or gemini. Empty disables name search; the hero falls back to a link.')
param aiSearchProvider string = ''

@description('Optional model override for AI_SEARCH_PROVIDER. Empty uses the provider default.')
param aiSearchModel string = ''

@secure()
@description('API key for AI_SEARCH_PROVIDER. Empty reuses AI_API_KEY when AI_SEARCH_PROVIDER equals AI_PROVIDER; otherwise search stays disabled.')
param aiSearchApiKey string = ''

@allowed(['stub', 'gmail'])
@description('Ops/audit mail provider (e.g. new-user signup alerts via Google Workspace SMTP).')
param auditMailProvider string = 'stub'

@description('Audit mail From address.')
param auditMailFrom string = 'admin@kodem.co.il'

@description('Google Workspace mailbox for audit SMTP.')
param auditSmtpUser string = ''

@secure()
@description('Google app password when auditMailProvider=gmail.')
param auditSmtpPass string = ''

@description('Region for the PostgreSQL flexible server. Defaults to the region of everything else; override it when the subscription is not allowed to provision flexible servers there. See "PostgreSQL is not available in this region" in deploy/azure/README.md.')
param postgresLocation string = location

@description('PostgreSQL major version.')
param postgresVersion string = '16'

@description('Compute tier for the PostgreSQL flexible server.')
param postgresSkuName string = 'Standard_B1ms'

@allowed(['Burstable', 'GeneralPurpose', 'MemoryOptimized'])
param postgresSkuTier string = 'Burstable'

@description('PostgreSQL storage in GB.')
param postgresStorageGb int = 32

@description('Log Analytics retention in days.')
param logRetentionDays int = 30

@description('Replica bounds for the api container app.')
param apiMinReplicas int = 1
param apiMaxReplicas int = 3

@description('Replica bounds for the app container app.')
param appMinReplicas int = 1
param appMaxReplicas int = 3

@description('Replica bounds for the website crawler. Its replicas share one queue, and no website is ever read faster because there are more of them.')
param crawlerMinReplicas int = 1
param crawlerMaxReplicas int = 2

@description('Copies the active website pages of each customer to a private storage container. The identity needs a role on it first: see the README.')
param siteExportEnabled bool = false

@description('Replica bounds for the marketing container app.')
param marketingMinReplicas int = 1
param marketingMaxReplicas int = 3

// Container app names are also their internal DNS names inside the Container Apps
// environment, so they stay identical across environments: the app image bakes
// API_ORIGIN=http://kodem-api at build time and must resolve in dev and prod alike.
var apiAppName = 'kodem-api'
var workerAppName = 'kodem-worker'
var crawlerAppName = 'kodem-crawler'
var webAppName = 'kodem-app'
var marketingAppName = 'kodem-marketing'
var migrateJobName = 'kodem-migrate'

var prefix = 'kodem-${environmentName}'
var databaseName = 'kodem'
var resolvedIdentityName = empty(managedIdentityName) ? '${prefix}-identity' : managedIdentityName
// AI_SEARCH_API_KEY is set only when given: a placeholder value would shadow the
// AI_API_KEY fallback the API uses when AI_SEARCH_PROVIDER equals AI_PROVIDER.
var apiSearchSecrets = empty(aiSearchApiKey) ? [] : [
  {
    name: 'ai-search-api-key'
    value: aiSearchApiKey
  }
]
var apiSearchKeyEnv = empty(aiSearchApiKey) ? [] : [
  { name: 'AI_SEARCH_API_KEY', secretRef: 'ai-search-api-key' }
]
// Container Apps will not pull a new image that reuses a tag. Changing the
// revision suffix forces a new revision, which pulls whatever imageTag names.
var revisionSuffix = toLower(take(replace(replace(replace(imageTag, '.', ''), '-', ''), '_', ''), 20))

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: logRetentionDays
  }
}

// The identity and its AcrPull grant are created by the bootstrap script rather than
// here: it keeps the CI principal down to Contributor (creating role assignments needs
// more than that), and it means the grant has long since propagated by the time the
// first revision tries to pull an image.
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: resolvedIdentityName
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' existing = {
  name: containerRegistryName
}

// The flexible server name becomes a public DNS label, so it needs to be globally
// unique rather than just unique inside the resource group.
resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${prefix}-pg-${uniqueString(resourceGroup().id)}'
  location: postgresLocation
  sku: {
    name: postgresSkuName
    tier: postgresSkuTier
  }
  properties: {
    version: postgresVersion
    administratorLogin: postgresAdminUser
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: postgresStorageGb
      autoGrow: 'Enabled'
    }
    backup: {
      backupRetentionDays: environmentName == 'prod' ? 14 : 7
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

resource postgresDatabase 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: databaseName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

// Container Apps egress IPs are not stable, so the services reach PostgreSQL through
// the "allow Azure services" rule (the 0.0.0.0 sentinel) rather than an IP allowlist.
resource postgresAllowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: postgres
  name: 'AllowAllAzureServices'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
}

resource containerEnv 'Microsoft.App/managedEnvironments@2025-07-01' = {
  name: '${prefix}-env'
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

var loginServer = registry.properties.loginServer
var resolvedAppUrl = empty(appCustomDomain)
  ? 'https://${webAppName}.${containerEnv.properties.defaultDomain}'
  : 'https://${appCustomDomain}'
var resolvedApiUrl = empty(apiCustomDomain)
  ? 'https://${apiAppName}.${containerEnv.properties.defaultDomain}'
  : 'https://${apiCustomDomain}'
var resolvedMarketingUrl = empty(marketingCustomDomain)
  ? 'https://${marketingAppName}.${containerEnv.properties.defaultDomain}'
  : 'https://${marketingCustomDomain}'
var databaseUrl = 'postgresql://${postgresAdminUser}:${uriComponent(postgresAdminPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=require'

var registryConfig = [
  {
    server: loginServer
    identity: identity.id
  }
]

var managedIdentity = {
  type: 'UserAssigned'
  userAssignedIdentities: {
    '${identity.id}': {}
  }
}

// Only the managed identity opens it: no keys and no public access. Its role is granted
// by hand, because the CI principal cannot create role assignments.
resource siteStorage 'Microsoft.Storage/storageAccounts@2023-05-01' = if (siteExportEnabled) {
  name: 'kodem${environmentName}${uniqueString(resourceGroup().id)}'
  location: location
  kind: 'StorageV2'
  sku: {
    name: 'Standard_LRS'
  }
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource siteStorageBlobs 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = if (siteExportEnabled) {
  parent: siteStorage
  name: 'default'
}

resource sitePagesContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = if (siteExportEnabled) {
  parent: siteStorageBlobs
  name: 'site-pages'
  properties: {
    publicAccess: 'None'
  }
}

var siteExportEnv = siteExportEnabled ? [
  { name: 'SITE_EXPORT_CONTAINER_URL', value: '${siteStorage!.properties.primaryEndpoints.blob}site-pages' }
  { name: 'AZURE_CLIENT_ID', value: identity.properties.clientId }
] : []

resource api 'Microsoft.App/containerApps@2025-07-01' = {
  name: apiAppName
  location: location
  identity: managedIdentity
  dependsOn: [
    postgresDatabase
    postgresAllowAzure
  ]
  properties: {
    managedEnvironmentId: containerEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3333
        transport: 'auto'
        // The web tier proxies /api/* to http://kodem-api over the environment's
        // internal network, so plain HTTP has to keep working inside the environment.
        // Turning this off makes Envoy answer those hops with a redirect to a
        // hostname that only resolves inside Azure.
        allowInsecure: true
        // Disabled first, then SniEnabled with our named certificate. Auto is not
        // used: it issues a second certificate under <hostname>-kodem-pr-… and
        // Azure allows only one per hostname in the environment.
        customDomains: empty(apiCustomDomain)
          ? []
          : bindApiCertificate
            ? [
                {
                  name: apiCustomDomain
                  bindingType: 'SniEnabled'
                  certificateId: resourceId('Microsoft.App/managedEnvironments/managedCertificates', containerEnv.name, replace(apiCustomDomain, '.', '-'))
                }
              ]
            : [
                {
                  name: apiCustomDomain
                  bindingType: 'Disabled'
                }
              ]
      }
      registries: registryConfig
      secrets: concat([
        {
          name: 'database-url'
          value: databaseUrl
        }
        {
          name: 'jwt-secret'
          value: jwtSecret
        }
        {
          name: 'google-client-secret'
          value: empty(googleClientSecret) ? 'google-client-secret' : googleClientSecret
        }
        {
          name: 'google-sheets-client-secret'
          value: empty(googleSheetsClientSecret) ? 'google-sheets-client-secret' : googleSheetsClientSecret
        }
        {
          name: 'google-analytics-client-secret'
          value: empty(googleAnalyticsClientSecret) ? 'google-analytics-client-secret' : googleAnalyticsClientSecret
        }
        {
          name: 'google-business-client-secret'
          value: empty(googleBusinessClientSecret) ? 'google-business-client-secret' : googleBusinessClientSecret
        }
        {
          name: 'google-workspace-client-secret'
          value: empty(googleWorkspaceClientSecret) ? 'google-workspace-client-secret' : googleWorkspaceClientSecret
        }
        {
          name: 'meta-facebook-client-secret'
          value: empty(metaFacebookClientSecret) ? 'meta-facebook-client-secret' : metaFacebookClientSecret
        }
        {
          name: 'meta-instagram-client-secret'
          value: empty(metaInstagramClientSecret) ? 'meta-instagram-client-secret' : metaInstagramClientSecret
        }
        {
          name: 'meta-whatsapp-client-secret'
          value: empty(metaWhatsappClientSecret) ? 'meta-whatsapp-client-secret' : metaWhatsappClientSecret
        }
        {
          name: 'meta-app-secret'
          value: empty(metaAppSecret) ? 'meta-app-secret' : metaAppSecret
        }
        {
          name: 'meta-webhook-verify-token'
          value: empty(metaWebhookVerifyToken) ? 'meta-webhook-verify-token' : metaWebhookVerifyToken
        }
        {
          name: 'connection-credentials-key'
          value: empty(connectionCredentialsKey) ? 'connection-credentials-key-change-me' : connectionCredentialsKey
        }
        {
          name: 'github-client-secret'
          value: empty(githubClientSecret) ? 'github-client-secret' : githubClientSecret
        }
        {
          name: 'facebook-client-secret'
          value: empty(facebookClientSecret) ? 'facebook-client-secret' : facebookClientSecret
        }
        {
          name: 'resend-api-key'
          value: empty(resendApiKey) ? 'resend-api-key' : resendApiKey
        }
        {
          name: 'ai-api-key'
          value: empty(aiApiKey) ? 'ai-api-key' : aiApiKey
        }
        {
          name: 'audit-smtp-pass'
          value: empty(auditSmtpPass) ? 'audit-smtp-pass' : auditSmtpPass
        }
      ], apiSearchSecrets)
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'api'
          image: '${loginServer}/kodem-api:${imageTag}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: concat([
            { name: 'NODE_ENV', value: 'production' }
            { name: 'PORT', value: '3333' }
            { name: 'MIGRATE_ON_START', value: apiMigrateOnStart ? 'true' : 'false' }
            { name: 'APP_URL', value: resolvedAppUrl }
            { name: 'MARKETING_URL', value: resolvedMarketingUrl }
            { name: 'COOKIE_SECURE', value: 'true' }
            { name: 'FEATURE_FLAG_ENV', value: environmentName == 'prod' ? 'production' : 'development' }
            { name: 'SIGNUP_ADMIN_EMAIL', value: environmentName == 'prod' ? signupAdminEmail : '' }
            { name: 'SUPER_ADMIN_EMAIL', value: superAdminEmail }
            { name: 'MAIL_FROM', value: mailFrom }
            { name: 'SYSTEM_MAIL_PROVIDER', value: systemMailProvider }
            { name: 'RESEND_API_KEY', secretRef: 'resend-api-key' }
            { name: 'AI_PROVIDER', value: aiProvider }
            { name: 'AI_API_KEY', secretRef: 'ai-api-key' }
            { name: 'AUDIT_MAIL_PROVIDER', value: auditMailProvider }
            { name: 'AUDIT_MAIL_FROM', value: auditMailFrom }
            { name: 'AUDIT_SMTP_USER', value: auditSmtpUser }
            { name: 'AUDIT_SMTP_PASS', secretRef: 'audit-smtp-pass' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
            { name: 'GOOGLE_CLIENT_ID', value: empty(googleClientId) ? 'google-client-id' : googleClientId }
            { name: 'GOOGLE_CLIENT_SECRET', secretRef: 'google-client-secret' }
            { name: 'GOOGLE_CALLBACK_URL', value: '${resolvedAppUrl}/api/auth/google/callback' }
            { name: 'GOOGLE_SHEETS_CLIENT_ID', value: googleSheetsClientId }
            { name: 'GOOGLE_SHEETS_CLIENT_SECRET', secretRef: 'google-sheets-client-secret' }
            { name: 'GOOGLE_SHEETS_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/google/google_sheets/callback' }
            { name: 'GOOGLE_ANALYTICS_CLIENT_ID', value: googleAnalyticsClientId }
            { name: 'GOOGLE_ANALYTICS_CLIENT_SECRET', secretRef: 'google-analytics-client-secret' }
            { name: 'GOOGLE_ANALYTICS_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/google/google_analytics/callback' }
            { name: 'GOOGLE_BUSINESS_CLIENT_ID', value: googleBusinessClientId }
            { name: 'GOOGLE_BUSINESS_CLIENT_SECRET', secretRef: 'google-business-client-secret' }
            { name: 'GOOGLE_BUSINESS_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/google/google_business/callback' }
            { name: 'GOOGLE_WORKSPACE_CLIENT_ID', value: googleWorkspaceClientId }
            { name: 'GOOGLE_WORKSPACE_CLIENT_SECRET', secretRef: 'google-workspace-client-secret' }
            { name: 'GOOGLE_WORKSPACE_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/google/google_workspace/callback' }
            { name: 'META_FACEBOOK_CLIENT_ID', value: metaFacebookClientId }
            { name: 'META_FACEBOOK_CLIENT_SECRET', secretRef: 'meta-facebook-client-secret' }
            { name: 'META_FACEBOOK_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/meta/facebook/callback' }
            { name: 'META_INSTAGRAM_CLIENT_ID', value: metaInstagramClientId }
            { name: 'META_INSTAGRAM_CLIENT_SECRET', secretRef: 'meta-instagram-client-secret' }
            { name: 'META_INSTAGRAM_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/meta/instagram/callback' }
            { name: 'META_WHATSAPP_CLIENT_ID', value: metaWhatsappClientId }
            { name: 'META_WHATSAPP_CLIENT_SECRET', secretRef: 'meta-whatsapp-client-secret' }
            { name: 'META_WHATSAPP_CALLBACK_URL', value: '${resolvedAppUrl}/api/connections/oauth/meta/whatsapp/callback' }
            { name: 'META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID', value: metaWhatsappEmbeddedSignupConfigId }
            { name: 'META_APP_SECRET', secretRef: 'meta-app-secret' }
            { name: 'META_WEBHOOK_VERIFY_TOKEN', secretRef: 'meta-webhook-verify-token' }
            { name: 'CONNECTION_CREDENTIALS_KEY', secretRef: 'connection-credentials-key' }
            { name: 'GITHUB_CLIENT_ID', value: empty(githubClientId) ? 'github-client-id' : githubClientId }
            { name: 'GITHUB_CLIENT_SECRET', secretRef: 'github-client-secret' }
            { name: 'GITHUB_CALLBACK_URL', value: '${resolvedAppUrl}/api/auth/github/callback' }
            { name: 'FACEBOOK_CLIENT_ID', value: empty(facebookClientId) ? 'facebook-client-id' : facebookClientId }
            { name: 'FACEBOOK_CLIENT_SECRET', secretRef: 'facebook-client-secret' }
            { name: 'FACEBOOK_CALLBACK_URL', value: '${resolvedAppUrl}/api/auth/facebook/callback' }
            { name: 'AI_SEARCH_PROVIDER', value: aiSearchProvider }
            { name: 'AI_SEARCH_MODEL', value: aiSearchModel }
          ], apiSearchKeyEnv)
          probes: [
            {
              type: 'Readiness'
              httpGet: {
                path: '/api/health'
                port: 3333
              }
              initialDelaySeconds: 10
              periodSeconds: 10
              failureThreshold: 6
            }
            {
              type: 'Liveness'
              httpGet: {
                path: '/api/health'
                port: 3333
              }
              initialDelaySeconds: 60
              periodSeconds: 30
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: apiMinReplicas
        maxReplicas: apiMaxReplicas
      }
    }
  }
}

// Runs `prisma migrate deploy` once per deploy, from the api image. deploy.yml points
// it at the new image and starts it before applying this template, so a migration
// runs exactly once and a failed one stops the deploy while the old revisions keep
// serving. It is never started by the template itself.
resource migrateJob 'Microsoft.App/jobs@2025-07-01' = {
  name: migrateJobName
  location: location
  identity: managedIdentity
  dependsOn: [
    postgresDatabase
    postgresAllowAzure
  ]
  properties: {
    environmentId: containerEnv.id
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 900
      replicaRetryLimit: 0
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      registries: registryConfig
      secrets: [
        {
          name: 'database-url'
          value: databaseUrl
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: '${loginServer}/kodem-api:${imageTag}'
          args: [
            'migrate'
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
          ]
        }
      ]
    }
  }
}

// The worker polls the event queue, so it stays pinned to a single replica to avoid
// two runners picking up the same pending events.
resource worker 'Microsoft.App/containerApps@2025-07-01' = {
  name: workerAppName
  location: location
  identity: managedIdentity
  dependsOn: [
    api
  ]
  properties: {
    managedEnvironmentId: containerEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registryConfig
      secrets: [
        {
          name: 'database-url'
          value: databaseUrl
        }
        // Same values as the api: credentials it encrypts are decrypted here.
        {
          name: 'connection-credentials-key'
          value: empty(connectionCredentialsKey) ? 'connection-credentials-key-change-me' : connectionCredentialsKey
        }
        {
          name: 'ai-api-key'
          value: empty(aiApiKey) ? 'ai-api-key' : aiApiKey
        }
        {
          name: 'resend-api-key'
          value: empty(resendApiKey) ? 'resend-api-key' : resendApiKey
        }
      ]
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'worker'
          image: '${loginServer}/kodem-worker:${imageTag}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: concat([
            { name: 'NODE_ENV', value: 'production' }
            { name: 'WORKER_JOBS', value: 'events' }
            { name: 'WORKER_PORT', value: '3334' }
            { name: 'WORKER_POLL_MS', value: '2000' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            // The agent runs here: it decrypts channel credentials, calls the model
            // and emails the owner a link to the conversation.
            { name: 'APP_URL', value: resolvedAppUrl }
            { name: 'CONNECTION_CREDENTIALS_KEY', secretRef: 'connection-credentials-key' }
            { name: 'AI_PROVIDER', value: aiProvider }
            { name: 'AI_API_KEY', secretRef: 'ai-api-key' }
            { name: 'MAIL_FROM', value: mailFrom }
            { name: 'SYSTEM_MAIL_PROVIDER', value: systemMailProvider }
            { name: 'RESEND_API_KEY', secretRef: 'resend-api-key' }
          ], siteExportEnv)
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/worker/health'
                port: 3334
              }
              initialDelaySeconds: 30
              periodSeconds: 30
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
    }
  }
}

// The same image as the worker, running only website crawls. Its replicas share the
// work through the database, so it scales on its own without touching the event queue.
resource crawler 'Microsoft.App/containerApps@2025-07-01' = {
  name: crawlerAppName
  location: location
  identity: managedIdentity
  dependsOn: [
    api
  ]
  properties: {
    managedEnvironmentId: containerEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registryConfig
      secrets: [
        // Its scanners mostly wait for websites: a small pool per replica keeps the
        // other services' connections free when it scales out.
        {
          name: 'database-url'
          value: '${databaseUrl}&connection_limit=4&pool_timeout=20'
        }
      ]
    }
    template: {
      revisionSuffix: revisionSuffix
      // Longer than one page request, so a stopped scanner can hand its page back.
      terminationGracePeriodSeconds: 30
      containers: [
        {
          name: 'crawler'
          image: '${loginServer}/kodem-worker:${imageTag}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'WORKER_JOBS', value: 'crawl' }
            { name: 'WORKER_PORT', value: '3334' }
            { name: 'WORKER_POLL_MS', value: '2000' }
            { name: 'SITE_CRAWL_SCANNERS', value: '8' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: {
                path: '/worker/health'
                port: 3334
              }
              initialDelaySeconds: 30
              periodSeconds: 30
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: crawlerMinReplicas
        maxReplicas: crawlerMaxReplicas
        rules: [
          {
            name: 'cpu'
            custom: {
              type: 'cpu'
              metadata: {
                type: 'Utilization'
                value: '60'
              }
            }
          }
        ]
      }
    }
  }
}

resource web 'Microsoft.App/containerApps@2025-07-01' = {
  name: webAppName
  location: location
  identity: managedIdentity
  dependsOn: [
    api
  ]
  properties: {
    managedEnvironmentId: containerEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3000
        transport: 'auto'
        allowInsecure: false
        customDomains: empty(appCustomDomain)
          ? []
          : bindAppCertificate
            ? [
                {
                  name: appCustomDomain
                  bindingType: 'SniEnabled'
                  certificateId: resourceId('Microsoft.App/managedEnvironments/managedCertificates', containerEnv.name, replace(appCustomDomain, '.', '-'))
                }
              ]
            : [
                {
                  name: appCustomDomain
                  bindingType: 'Disabled'
                }
              ]
      }
      registries: registryConfig
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'app'
          image: '${loginServer}/kodem-app:${imageTag}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          // API_ORIGIN is baked into the Next.js standalone build, so it is a build
          // arg in the deploy workflow rather than a variable here.
          env: [
            { name: 'NODE_ENV', value: 'production' }
            { name: 'PORT', value: '3000' }
            { name: 'HOSTNAME', value: '0.0.0.0' }
          ]
          // Probes the Next.js server itself, not '/api/health', so an api blip does
          // not also take the web tier out of rotation.
          probes: [
            {
              type: 'Readiness'
              httpGet: {
                path: '/'
                port: 3000
              }
              initialDelaySeconds: 10
              periodSeconds: 10
              failureThreshold: 6
            }
          ]
        }
      ]
      scale: {
        minReplicas: appMinReplicas
        maxReplicas: appMaxReplicas
      }
    }
  }
}

// Named certificates (app-kodem-co-il, api-kodem-co-il, marketing host). Issued only
// after the hostname is on the app (Disabled); bound on a later apply (SniEnabled) so
// the app does not have to name a certificate that does not exist yet.
resource appCertificate 'Microsoft.App/managedEnvironments/managedCertificates@2025-07-01' = if (!empty(appCustomDomain) && !bindAppCertificate) {
  parent: containerEnv
  name: replace(appCustomDomain, '.', '-')
  location: location
  properties: {
    subjectName: appCustomDomain
    domainControlValidation: 'CNAME'
  }
  dependsOn: [
    web
  ]
}

resource apiCertificate 'Microsoft.App/managedEnvironments/managedCertificates@2025-07-01' = if (!empty(apiCustomDomain) && !bindApiCertificate) {
  parent: containerEnv
  name: replace(apiCustomDomain, '.', '-')
  location: location
  properties: {
    subjectName: apiCustomDomain
    domainControlValidation: 'CNAME'
  }
  dependsOn: [
    api
  ]
}

resource marketing 'Microsoft.App/containerApps@2025-07-01' = {
  name: marketingAppName
  location: location
  identity: managedIdentity
  properties: {
    managedEnvironmentId: containerEnv.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 80
        transport: 'auto'
        allowInsecure: false
        customDomains: empty(marketingCustomDomain)
          ? []
          : bindMarketingCertificate
            ? [
                {
                  name: marketingCustomDomain
                  bindingType: 'SniEnabled'
                  certificateId: resourceId('Microsoft.App/managedEnvironments/managedCertificates', containerEnv.name, replace(marketingCustomDomain, '.', '-'))
                }
              ]
            : [
                {
                  name: marketingCustomDomain
                  bindingType: 'Disabled'
                }
              ]
      }
      registries: registryConfig
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'marketing'
          image: '${loginServer}/kodem-marketing:${imageTag}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          probes: [
            {
              type: 'Readiness'
              httpGet: {
                path: '/health'
                port: 80
              }
              initialDelaySeconds: 5
              periodSeconds: 10
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: marketingMinReplicas
        maxReplicas: marketingMaxReplicas
      }
    }
  }
}

resource marketingCertificate 'Microsoft.App/managedEnvironments/managedCertificates@2025-07-01' = if (!empty(marketingCustomDomain) && !bindMarketingCertificate) {
  parent: containerEnv
  name: replace(marketingCustomDomain, '.', '-')
  location: location
  properties: {
    subjectName: marketingCustomDomain
    // Apex (kodem.co.il) cannot use CNAME validation; subdomains (dev.kodem.co.il) can.
    domainControlValidation: length(split(marketingCustomDomain, '.')) <= 2 ? 'HTTP' : 'CNAME'
  }
  dependsOn: [
    marketing
  ]
}

output appFqdn string = web.properties.configuration.ingress.fqdn
output appUrlResolved string = resolvedAppUrl
output apiFqdn string = api.properties.configuration.ingress.fqdn
output apiUrlResolved string = resolvedApiUrl
output marketingFqdn string = marketing.properties.configuration.ingress.fqdn
output marketingUrlResolved string = resolvedMarketingUrl
output appCustomDomainConfigured string = appCustomDomain
output apiCustomDomainConfigured string = apiCustomDomain
output marketingCustomDomainConfigured string = marketingCustomDomain
output containerRegistryLoginServer string = loginServer
output postgresFqdn string = postgres.properties.fullyQualifiedDomainName
output apiInternalOrigin string = 'http://${apiAppName}'
